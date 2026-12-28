import {headers} from "next/headers";

// A page opened while a new version is being released can ask for a stylesheet that no longer
// exists, which leaves the basket and page layout unstyled. Reloading fetches current file names.
// The time check stops a stylesheet that keeps failing from reloading the page in a loop.
const script = `(function(){
var key="malabar-style-reload";
function ours(link){return link&&link.tagName==="LINK"&&link.rel==="stylesheet"&&link.href.indexOf(location.origin+"/_next/static/")===0}
function reload(){try{if(Date.now()-Number(sessionStorage.getItem(key)||0)<60000)return;sessionStorage.setItem(key,String(Date.now()))}catch(error){return}location.reload()}
function failed(link){try{return !link.sheet||!link.sheet.cssRules.length}catch(error){return true}}
addEventListener("error",function(event){if(ours(event.target))reload()},true);
addEventListener("load",function(){if(Array.prototype.some.call(document.querySelectorAll("link[rel=stylesheet]"),function(link){return ours(link)&&failed(link)}))reload()});
})();`;

export async function StylesheetRecovery() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // React drops the nonce from the client-side element, so it differs from the server HTML.
  return <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{__html: script}} />;
}
