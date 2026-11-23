// Travel map for the About page: Natural Earth countries (world-atlas TopoJSON, public domain data) in the
// Equal Earth projection, visited countries highlighted, tiny ones marked with a dot.
// Usage: node scripts/travel-map.mjs
//   -> public/images/about/mapa-cest.svg (the map image)
//   -> src/data/travel-map.json (visited countries' shapes for the clickable overlay on the About page)
// This list is the single source of truth: ISO 3166 code, the name as Natural Earth spells it and,
// when we have one, the destination guide's slug without the locale suffix (francie -> francie-cs).
import fs from "node:fs";

const VISITED = [
	["AD", "Andorra", "andorra"], ["FR", "France", "francie"], ["IT", "Italy", "italie"], ["LU", "Luxembourg", "lucemburk"], ["MC", "Monaco", "monaco"], ["DE", "Germany", "nemecko"],
	["NO", "Norway", "norsko"], ["SM", "San Marino", "san-marino"], ["SI", "Slovenia", "slovinsko"], ["ES", "Spain", "spanelsko"], ["SE", "Sweden", "svedsko"],
	["CH", "Switzerland", "svycarsko"], ["VA", "Vatican", "vatikan"],
	["DO", "Dominican Rep.", "dominikanska-republika"], ["EC", "Ecuador", "ekvador"], ["MX", "Mexico", "mexico"], ["PR", "Puerto Rico", "portoriko"], ["VI", "U.S. Virgin Is.", "americke-panenske-ostrovy"],
	["VG", "British Virgin Is.", "britske-panenske-ostrovy"], ["PE", "Peru"],
	["ID", "Indonesia", "indonesie"], ["MY", "Malaysia", "malajsie"], ["SG", "Singapore", "singapur"], ["LK", "Sri Lanka", "sri-lanka"], ["TH", "Thailand", "thajsko"],
	["VN", "Vietnam", "vietnam"], ["JP", "Japan"],
	["MU", "Mauritius", "mauricius"], ["SC", "Seychelles"], ["KE", "Kenya"],
	["AU", "Australia"], ["NZ", "New Zealand"], ["WS", "Samoa", "samoa"],
];
const out = new URL("../public/images/about/mapa-cest.svg", import.meta.url);
const outJson = new URL("../src/data/travel-map.json", import.meta.url);
const byName = new Map(VISITED.map(([iso, name, guide]) => [name, { iso, guide }]));
const visited = new Set(byName.keys());
const topo = await (await fetch("https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json")).json();
const { scale, translate } = topo.transform;

// Decode delta-encoded, quantized arcs into lon/lat.
const arcs = topo.arcs.map((arc) => {
	let x = 0, y = 0;
	return arc.map(([dx, dy]) => {
		x += dx; y += dy;
		return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
	});
});
const arcPoints = (i) => (i >= 0 ? arcs[i] : arcs[~i].slice().reverse());
const ring = (indices) => indices.flatMap((i, k) => (k ? arcPoints(i).slice(1) : arcPoints(i)));

// Equal Earth projection (Šavrič, Patterson, Jenny 2018).
const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2;
function project([lon, lat]) {
	const l = (lon * Math.PI) / 180, p = (lat * Math.PI) / 180;
	const t = Math.asin(M * Math.sin(p)), t2 = t * t, t6 = t2 * t2 * t2;
	const x = (l * Math.cos(t)) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)));
	const y = t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2));
	return [x, y];
}
const W = 1000;
const kx = W / (2 * project([180, 0])[0]);
const top = project([0, 84])[1], bottom = project([0, -58])[1];
const H = Math.round((top - bottom) * kx);
const toPx = (pt) => {
	const [x, y] = project(pt);
	return [W / 2 + x * kx, (top - y) * kx];
};

// Rings that cross the antimeridian (Russia, Fiji, Alaska) are unwrapped to one side; the viewBox clips the overflow.
function unwrap(points) {
	const crosses = points.some((p, i) => i && Math.abs(p[0] - points[i - 1][0]) > 180);
	if (!crosses) return points;
	const east = points.filter(([lon]) => lon > 0).length > points.length / 2;
	return points.map(([lon, lat]) => [east && lon < 0 ? lon + 360 : !east && lon > 0 ? lon - 360 : lon, lat]);
}

function pathFor(polys, keep = () => true) {
	let d = "", area = 0, cx = 0, cy = 0, n = 0;
	for (const poly of polys) for (const r of poly) {
		let last = null, seg = "";
		const lonlat = unwrap(ring(r));
		if (!keep(lonlat)) continue;
		const pts = lonlat.filter(([, lat]) => lat > -60).map(toPx);
		for (const [x, y] of pts) {
			if (last && Math.hypot(x - last[0], y - last[1]) < 1.0) continue;
			seg += (seg ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
			last = [x, y]; cx += x; cy += y; n++;
		}
		if (seg) d += seg + "Z";
		for (let i = 0; i < pts.length; i++) {
			const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
			area += x1 * y2 - x2 * y1;
		}
	}
	return { d, area: Math.abs(area / 2), c: n ? [cx / n, cy / n] : null };
}

const base = [], hits = [], dots = [], found = new Set(), shapes = [];
for (const g of topo.objects.countries.geometries) {
	if (!g.arcs || g.properties.name === "Antarctica") continue;
	const polys = g.type === "Polygon" ? [g.arcs] : g.arcs;
	// Only metropolitan France counts as visited (no French Guiana or Indian Ocean islands).
	const keep = g.properties.name === "France" ? (pts) => pts[0][0] > -10 && pts[0][0] < 15 : undefined;
	const { d, area, c } = pathFor(polys, keep);
	if (!d && !c) continue;
	const name = g.properties.name;
	if (visited.has(name)) {
		found.add(name);
		hits.push(`<path d="${d}"><title>${name}</title></path>`);
		// Tiny countries and islands get a dot so they are visible at all.
		const dot = area < 40 && c ? [+c[0].toFixed(1), +c[1].toFixed(1)] : null;
		if (dot) dots.push(`<circle cx="${dot[0]}" cy="${dot[1]}" r="4"><title>${name}</title></circle>`);
		shapes.push({ ...byName.get(name), d, dot });
	} else if (d) base.push(`<path d="${d}"/>`);
}
const missing = [...visited].filter((v) => !found.has(v));
if (missing.length) console.error("not found in map data:", missing.join(", "));

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img">
<g fill="#e6dccb" stroke="#fbf6ee" stroke-width="0.4">${base.join("")}</g>
<g fill="#1f6f8b" stroke="#fbf6ee" stroke-width="0.4">${hits.join("")}</g>
<g fill="#bf4f37" stroke="#fbf6ee" stroke-width="1.2">${dots.join("")}</g>
</svg>`;
fs.writeFileSync(out, svg);
fs.writeFileSync(outJson, JSON.stringify({ width: W, height: H, countries: shapes }));
console.log(`mapa-cest.svg: ${found.size} visited countries, ${(svg.length / 1024).toFixed(0)} KB`);
