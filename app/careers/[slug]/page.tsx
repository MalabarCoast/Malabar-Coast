import type {Metadata} from "next";
import Link from "next/link";
import {notFound} from "next/navigation";
import {JsonLd} from "../../components/json-ld";
import {getCareerBySlug, listOtherOpenCareers} from "../../lib/career-store";
import {careerApplicationMailto, careerPayLabel, careerSlug, isPublicCareer} from "../../lib/careers";
import {absoluteUrl, breadcrumbSchema, metaDescription, site} from "../../lib/site";
import {zonedDateTimeToDate} from "../../lib/service-availability";

export const dynamic = "force-dynamic";

function lines(value: string) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function publishedAndOpen(job: Awaited<ReturnType<typeof getCareerBySlug>>) {
  return Boolean(job && isPublicCareer(job));
}

function schemaEmploymentType(value: string) {
  const normalised = value.toLowerCase();
  if (normalised.includes("part")) return "PART_TIME";
  if (normalised.includes("full")) return "FULL_TIME";
  if (normalised.includes("temporary") || normalised.includes("seasonal")) return "TEMPORARY";
  if (normalised.includes("intern")) return "INTERN";
  if (normalised.includes("contract")) return "CONTRACTOR";
  return "OTHER";
}

export async function generateMetadata({params}: {params: Promise<{slug: string}>}): Promise<Metadata> {
  const {slug} = await params;
  const job = await getCareerBySlug(slug);
  if (!publishedAndOpen(job) || !job) return {title: "Role not available", robots: {index: false, follow: false}};
  const pay = careerPayLabel(job);
  const description = metaDescription(`${job.title} job at Malabar Coast in Holytown${pay ? `, ${pay}` : ""}. ${job.summary}`);
  return {
    title: `${job.title} Job in ${job.location}`,
    description,
    alternates: {canonical: `/careers/${slug}`},
    openGraph: {type: "website", siteName: site.name, locale: "en_GB", url: `/careers/${slug}`, title: `${job.title} | Malabar Coast Careers`, description, images: ["/og/home.jpg"]},
  };
}

export default async function CareerDetailPage({params}: {params: Promise<{slug: string}>}) {
  const {slug} = await params;
  const job = await getCareerBySlug(slug);
  if (!publishedAndOpen(job) || !job) notFound();

  const otherRoles = await listOtherOpenCareers(job.id);
  const salaryMin = job.salaryMin ?? null;
  const salaryMax = job.salaryMax ?? null;
  const pay = careerPayLabel(job);
  const applicationHref = careerApplicationMailto(job);
  const jobSchema = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    "@id": `${absoluteUrl(`/careers/${slug}`)}#job`,
    title: job.title,
    description: [job.summary, job.responsibilities, job.skills, job.benefits, job.hours ? `Working hours: ${job.hours}` : "", pay].filter(Boolean).map((value) => `<p>${value.replace(/[&<>]/g, (character) => ({"&":"&amp;", "<":"&lt;", ">":"&gt;"}[character]!)).replace(/\r?\n/g, "<br>")}</p>`).join(""),
    identifier: {"@type": "PropertyValue", name: "Malabar Coast", value: job.id},
    datePosted: job.createdAt,
    validThrough: job.closingDate ? new Date(zonedDateTimeToDate(`${job.closingDate}T23:59`, "Europe/London").getTime() + 59_000).toISOString() : undefined,
    employmentType: schemaEmploymentType(job.employmentType),
    url: absoluteUrl(`/careers/${slug}`),
    hiringOrganization: {"@type": "Organization", name: "Malabar Coast", sameAs: absoluteUrl("/"), logo: absoluteUrl("/malabar.png")},
    jobLocation: {"@type": "Place", address: {"@type": "PostalAddress", ...site.address}},
    ...(salaryMin !== null || salaryMax !== null ? {baseSalary: {
      "@type": "MonetaryAmount",
      currency: job.salaryCurrency || "GBP",
      value: {"@type": "QuantitativeValue", minValue: salaryMin ?? undefined, maxValue: salaryMax ?? undefined, unitText: job.salaryUnit || "HOUR"},
    }} : {}),
  };

  return <main className="careersPage careerDetailPage">
    <JsonLd data={[jobSchema, breadcrumbSchema(["Careers", "/careers"], [job.title, `/careers/${slug}`])]}/>
    <header className="careersHero careerDetailHero"><div className="careersHeroInner"><Link className="careerBack" href="/careers">← All opportunities</Link><p>{job.team || "Malabar Coast team"}</p><h1>{job.title}</h1><ul className="careerMeta" aria-label="Role details"><li>{job.location}</li><li>{job.employmentType}</li>{pay && <li>{pay}</li>}{job.hours && <li>{job.hours}</li>}</ul><span>{job.summary}</span><a className="careerApply" href={applicationHref}>Apply by email <span aria-hidden="true">↗</span></a></div></header>
    <article className="careerDetail">
      {job.responsibilities && <section><h2>What you&apos;ll do</h2><ul>{lines(job.responsibilities).map((line) => <li key={line}>{line}</li>)}</ul></section>}
      <section><h2>What we&apos;re looking for</h2><ul>{lines(job.skills).map((line) => <li key={line}>{line}</li>)}</ul></section>
      {job.benefits && <section><h2>What we offer</h2><ul>{lines(job.benefits).map((line) => <li key={line}>{line}</li>)}</ul></section>}
      <footer className="careerApplyPanel"><div className="careerApplicationCopy"><h2>How to apply</h2><p>Attach your CV and include your full name, phone number, current location, availability or notice period, and a short note about your relevant experience.</p>{job.closingDate && <p>Applications close on {job.closingDate}.</p>}<small>Please do not email passport, bank or other sensitive documents at this stage.</small></div><a className="careerApply" href={applicationHref}>Open application email <span aria-hidden="true">↗</span></a></footer>
      <section className="careerRelated"><h2>{otherRoles.length ? "Other open roles" : "About the restaurant"}</h2>
        {otherRoles.length > 0 && <ul>{otherRoles.map((role) => <li key={role.id}><Link className="careerTextLink" href={`/careers/${careerSlug(role)}`}>{role.title}</Link> · {role.employmentType}</li>)}</ul>}
        <p>See <Link className="careerTextLink" href="/restaurant">where you would be working</Link> or <Link className="careerTextLink" href="/menu">the menu you would be serving</Link>.</p>
      </section>
    </article>
  </main>;
}
