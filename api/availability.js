export default async function handler(req, res) {
  res.setHeader("Cache-Control", "s-maxage=21600, stale-while-revalidate=86400");
  if (req.method !== "GET") return res.status(405).json({ error: "Méthode non autorisée." });

  const title = String(req.query.title || "").trim();
  const type = String(req.query.type || "movie");
  if (!title || title.length > 180 || !["movie", "tv"].includes(type)) {
    return res.status(400).json({ error: "Titre ou type invalide." });
  }

  const token = process.env.TMDB_READ_ACCESS_TOKEN;
  if (!token) return res.status(503).json({ error: "La clé TMDB n'est pas encore configurée sur le serveur de test." });

  const headers = { Authorization: `Bearer ${token}`, accept: "application/json" };
  const base = "https://api.themoviedb.org/3";
  const searchUrl = new URL(`${base}/search/${type}`);
  searchUrl.searchParams.set("query", title);
  searchUrl.searchParams.set("language", "fr-FR");
  searchUrl.searchParams.set("include_adult", "false");

  try {
    const searchResponse = await fetch(searchUrl, { headers });
    if (!searchResponse.ok) throw new Error(`TMDB recherche (${searchResponse.status})`);
    const searchData = await searchResponse.json();
    const match = (searchData.results || [])[0];
    if (!match) return res.status(200).json({ found: false, title, offers: null, link: null });

    const providerResponse = await fetch(`${base}/${type}/${match.id}/watch/providers`, { headers });
    if (!providerResponse.ok) throw new Error(`TMDB disponibilités (${providerResponse.status})`);
    const providerData = await providerResponse.json();
    const fr = providerData.results?.FR || null;
    const clean = (items) => (items || []).map(p => ({
      provider_name: p.provider_name,
      logo_path: p.logo_path,
      provider_id: p.provider_id
    }));

    return res.status(200).json({
      found: true,
      title,
      matchedTitle: match.title || match.name || title,
      tmdbId: match.id,
      mediaType: type,
      link: fr?.link || `https://www.themoviedb.org/${type}/${match.id}/watch`,
      offers: fr ? {
        flatrate: clean(fr.flatrate),
        free: clean(fr.free),
        ads: clean(fr.ads),
        rent: clean(fr.rent),
        buy: clean(fr.buy)
      } : null
    });
  } catch (error) {
    return res.status(502).json({ error: "La recherche des disponibilités a échoué.", detail: error.message });
  }
}
