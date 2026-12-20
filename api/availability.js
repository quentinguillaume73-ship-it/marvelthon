export default async function handler(req, res) {
  res.setHeader("Cache-Control", "s-maxage=21600, stale-while-revalidate=86400");
  if (req.method !== "GET") return res.status(405).json({ error: "Méthode non autorisée." });

  const requestedTitle = String(req.query.title || "").trim();
  const type = String(req.query.type || "movie");
  if (!requestedTitle || requestedTitle.length > 180 || !["movie", "tv"].includes(type)) {
    return res.status(400).json({ error: "Titre ou type invalide." });
  }

  const token = process.env.TMDB_READ_ACCESS_TOKEN;
  if (!token) return res.status(503).json({ error: "La clé TMDB n'est pas encore configurée sur le serveur de test." });

  const headers = { Authorization: `Bearer ${token}`, accept: "application/json" };
  const base = "https://api.themoviedb.org/3";
  const normalize = (value) => String(value || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  const yearMatch = requestedTitle.match(/\((19|20)\d{2}\)\s*$/);
  const requestedYear = yearMatch ? yearMatch[0].replace(/\D/g, "") : null;
  let searchTitle = requestedTitle
    .replace(/\s*[–-]\s*Saison\s+\d+$/i, "")
    .replace(/\s*\((19|20)\d{2}\)\s*$/, "")
    .trim();

  try {
    const searchUrl = new URL(`${base}/search/${type}`);
    searchUrl.searchParams.set("query", searchTitle);
    searchUrl.searchParams.set("language", "fr-FR");
    searchUrl.searchParams.set("include_adult", "false");

    const searchResponse = await fetch(searchUrl, { headers });
    if (!searchResponse.ok) throw new Error(`TMDB recherche (${searchResponse.status})`);
    const searchData = await searchResponse.json();
    const wanted = normalize(searchTitle);
    const candidates = (searchData.results || []).filter((item) => {
      const names = [item.title, item.original_title, item.name, item.original_name]
        .map(normalize).filter(Boolean);
      if (!names.includes(wanted)) return false;
      if (requestedYear) {
        const date = item.release_date || item.first_air_date || "";
        if (!date.startsWith(requestedYear)) return false;
      }
      return true;
    });

    // Ne jamais afficher les offres d'un résultat seulement approximatif.
    const match = candidates[0];
    if (!match) {
      return res.status(200).json({
        found: false,
        title: requestedTitle,
        reason: "Aucune correspondance exacte (titre et année) trouvée.",
        offers: null,
        link: null
      });
    }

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
      title: requestedTitle,
      matchedTitle: match.title || match.name || requestedTitle,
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
