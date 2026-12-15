import { createHash, randomBytes } from "node:crypto";
import { applyPaymentEvent, attachCheckoutProviderReference, createCheckoutOrderAtomic } from "../../lib/order-store";
import { CheckoutValidationError, type OrderRecord, validateCheckout } from "../../lib/orders";
import {findActiveDiscountCode} from "../../lib/discount-store";
import { setOrderAccess, isOrderAccessConfigured } from "../../lib/order-access";
import { createStripeCheckout, isStripeConfigured } from "../../lib/payments/stripe";
import {getRestaurantSchedule} from "../../lib/schedule-store";
import {assertServiceAvailable, ServiceUnavailableError} from "../../lib/service-availability-store";
import { checkRateLimit, configuredSiteOrigin, getClientAddress, isTrustedOrigin, noStoreJson, readLimitedJson, RequestBodyTooLargeError } from "../../lib/security";
import {CheckoutCatalogueUnavailableError} from "@/sanity/lib/menu";

export const runtime = "nodejs";

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

type DiscountedCheckout = Awaited<ReturnType<typeof validateCheckout>> & {
  discountPercent?: number;
  discountPence: number;
  originalTotalPence: number;
};

function checkoutFingerprint(checkout: DiscountedCheckout) {
  return digest(JSON.stringify({
    provider: checkout.provider,
    fulfilment: checkout.fulfilment,
    customer: checkout.customer,
    deliveryAddress: checkout.deliveryAddress,
    requestedTime: checkout.requestedTime,
    orderNote: checkout.orderNote,
    lines: checkout.lines,
    discountCode: checkout.discountCode,
    discountPercent: checkout.discountPercent,
    discountPence: checkout.discountPence,
    totalPence: checkout.totalPence,
  }));
}

async function orderResponse(body: unknown, orderId: string, init: ResponseInit = {}) {
  const response = noStoreJson(body, init);
  await setOrderAccess(response, orderId);
  return response;
}

export async function POST(request: Request) {
  let order: OrderRecord | undefined;
  let createdByRequest = false;
  try {
    if (!isTrustedOrigin(request)) return noStoreJson({ error: "Invalid request origin." }, { status: 403 });
    const rate = checkRateLimit("checkout", getClientAddress(request), 12, 10 * 60_000);
    if (!rate.allowed) {
      const response = noStoreJson({ error: "Too many checkout attempts. Please wait and try again." }, { status: 429 });
      response.headers.set("Retry-After", String(rate.retryAfterSeconds));
      return response;
    }
    if (!isOrderAccessConfigured()) throw new Error("Order access signing is not configured.");

    const validatedCheckout = await validateCheckout(await readLimitedJson(request, 64_000), await getRestaurantSchedule());
    await assertServiceAvailable(validatedCheckout.fulfilment);
    const discount = validatedCheckout.discountCode ? await findActiveDiscountCode(validatedCheckout.discountCode) : null;
    if (validatedCheckout.discountCode && !discount) {
      throw new CheckoutValidationError("That discount code is not recognized or is no longer active.");
    }
    if (discount && validatedCheckout.discountPercent !== discount.percentOff) {
      throw new CheckoutValidationError("That discount has changed. Please reapply the code and review the updated total.");
    }
    const discountPence = discount ? Math.min(validatedCheckout.subtotalPence, Math.round(validatedCheckout.subtotalPence * discount.percentOff / 100)) : 0;
    const checkout = {
      ...validatedCheckout,
      discountCode: discount?.code,
      discountPercent: discount?.percentOff,
      discountPence,
      originalTotalPence: validatedCheckout.totalPence,
      totalPence: validatedCheckout.totalPence - discountPence,
    };
    const requestedKey = request.headers.get("idempotency-key") || "";
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(requestedKey)) {
      throw new CheckoutValidationError("A valid idempotency key is required.");
    }
    if (!isStripeConfigured()) throw new CheckoutValidationError("Stripe checkout is not available.");

    const idempotencyKeyHash = digest(requestedKey);
    const requestFingerprint = checkoutFingerprint(checkout);
    const orderId = `ord_${randomBytes(24).toString("base64url")}`;
    const now = new Date().toISOString();
    const createdOrder: OrderRecord = {
      id: orderId, createdAt: now, updatedAt: now, status: "pending_payment", paymentStatus: "pending", provider: checkout.provider,
      idempotencyKeyHash, requestFingerprint,
      customer: checkout.customer, fulfilment: checkout.fulfilment, requestedTime: checkout.requestedTime,
      deliveryAddress: checkout.deliveryAddress, orderNote: checkout.orderNote, lines: checkout.lines,
      subtotalPence: checkout.subtotalPence, deliveryFeePence: checkout.deliveryFeePence,
      discountCode: checkout.discountCode, discountPercent: checkout.discountPercent,
      discountPence: checkout.discountPence, originalTotalPence: checkout.originalTotalPence,
      totalPence: checkout.totalPence, currency: "GBP",
      statusHistory: [{ status: "pending_payment", at: now, actor: "system" }],
    };
    const atomic = await createCheckoutOrderAtomic(createdOrder);
    order = atomic.order;
    createdByRequest = atomic.result === "created";
    if (atomic.result === "conflict") {
      return noStoreJson({ error: "This checkout key was already used for a different order." }, { status: 409 });
    }
    if (atomic.order.providerCheckoutUrl) {
      return await orderResponse({ orderId: atomic.order.id, redirectUrl: atomic.order.providerCheckoutUrl }, atomic.order.id);
    }
    const baseUrl = configuredSiteOrigin(request);

    // Stripe uses the stable order ID as its idempotency key, so this also safely
    // recovers a process that stopped after session creation but before persistence.
    const payment = await createStripeCheckout(atomic.order, baseUrl);
    const attached = await attachCheckoutProviderReference(atomic.order.id, "stripe", payment.providerReference, payment.redirectUrl);
    if (!attached) throw new Error("Stripe checkout identity could not be attached to the order.");
    return await orderResponse({ orderId: atomic.order.id, redirectUrl: payment.redirectUrl }, atomic.order.id);
  } catch (error) {
    if (order && createdByRequest) await applyPaymentEvent({
      provider: order.provider,
      eventId: `checkout-error:${order.id}:${Date.now()}`,
      orderId: order.id,
      paymentStatus: "failed",
      outcome: "checkout_error",
    }).catch(() => false);
    const status = error instanceof RequestBodyTooLargeError ? 413 : error instanceof CheckoutCatalogueUnavailableError ? 503 : error instanceof ServiceUnavailableError ? 409 : error instanceof CheckoutValidationError || error instanceof SyntaxError ? 400 : 500;
    if (status === 500) console.error("Checkout could not be started.", error instanceof Error ? error.name : "UnknownError");
    const message = error instanceof RequestBodyTooLargeError
      ? "Checkout request is too large."
      : error instanceof ServiceUnavailableError || error instanceof CheckoutValidationError || error instanceof CheckoutCatalogueUnavailableError
        ? error.message
        : error instanceof SyntaxError
          ? "Checkout details are invalid."
          : "Checkout could not be started securely. Please try again.";
    return noStoreJson({ error: message }, { status });
  }
}
