// Made for Guy.
// "Mycelium users' favourites": the titles that the most copies of Mycelium have in Loved or Liked. Totals only: a title
// appears once at least FEWEST copies have it, and neither the row nor the stored list says whose they are or how many.
// Anyone can leave their titles out of the count in their settings (countFavs).
export const FEWEST = 5;

export async function countFavourites(env) {
  const out = {};
  for (const type of ["movie", "series"]) {
    const r = await env.DB.prepare("SELECT f.id, t.name, t.year, t.poster FROM (SELECT id, COUNT(DISTINCT uid) n FROM items INDEXED BY items_hearts "
      + "WHERE list IN ('loved', 'liked') AND type=? AND uid NOT IN (SELECT uid FROM users WHERE json_extract(settings,'$.countFavs')=0) "
      + "GROUP BY id HAVING n >= ?) f JOIN titles t ON t.id=f.id ORDER BY f.n DESC, t.vote DESC, f.id LIMIT 200").bind(type, FEWEST).all();
    out[type] = (r.results || []).map(x => ({ id: x.id, name: x.name, year: x.year || undefined, poster: x.poster || undefined }));
  }
  await env.DB.prepare("INSERT OR REPLACE INTO site_stats (k, v) VALUES ('favourites', ?)").bind(JSON.stringify({ at: Date.now(), ...out })).run();
  return { movie: out.movie.length, series: out.series.length };
}

const read = async env => { const r = await env.DB.prepare("SELECT v FROM site_stats WHERE k='favourites'").first(); return r ? JSON.parse(r.v) : null; };
export const favourites = async (env, type) => ((await read(env)) || {})[type] || [];
/** Once a day, from the update job. */
export async function dailyFavourites(env) {
  const had = await read(env);
  if (had && Date.now() - had.at < 23 * 36e5) return null;
  return countFavourites(env);
}
