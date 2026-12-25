// Signale à IndexNow (Bing, Yandex, Seznam…) les pages à relire.
//   node scripts/submit-indexnow.mjs                  toutes les adresses du plan du site
//   node scripts/submit-indexnow.mjs /plan-3d /tarifs seulement celles-ci
const host = "gleba.fr";
const key = "1c943f7c7006d54211c7143b25a23aa8";

async function duPlanDuSite() {
  const reponse = await fetch(`https://${host}/sitemap.xml`);
  if (!reponse.ok) throw new Error(`Plan du site illisible (${reponse.status})`);
  return [...(await reponse.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, adresse]) => adresse.replaceAll("&amp;", "&"));
}

const paths = process.argv.slice(2);
const urlList = paths.length ? paths.map((path) => new URL(path, `https://${host}`).toString()) : await duPlanDuSite();

const response = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify({
    host,
    key,
    keyLocation: `https://${host}/${key}.txt`,
    urlList,
  }),
});

if (!response.ok) {
  throw new Error(`IndexNow a répondu ${response.status}: ${await response.text()}`);
}

console.log(`IndexNow: ${response.status}, ${urlList.length} URL soumises.`);
