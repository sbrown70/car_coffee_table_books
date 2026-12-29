// Turns a typed phrase into a book plan. Pure functions, so tests can run in Node.

const STOP = new Set(["car", "cars", "the", "of", "from", "and", "in", "a", "an", "through", "ages", "era", "classic", "classics", "all", "great", "best", "famous", "models", "book", "with", "by", "for", "to", "on", "at", "or", "is", "some", "my", "me", "show", "about"]);

// "First generation" is not asking for the "firsts" theme.
const NO_PLURAL = new Set(["first", "last"]);

export function normalize(phrase) {
  return phrase.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9' -]/g, " ").replace(/\s+/g, " ").trim();
}

// Greedy longest match over word windows. Words that are no alias become text filters while
// at least one car still matches; the rest are reported as unmatched.
export function parse(phrase, catalog) {
  const words = normalize(phrase).split(" ").filter(Boolean);
  const topics = topicIndex(catalog.topics);
  const groups = [];
  const loose = [];
  let topic = null;
  for (let i = 0; i < words.length;) {
    let hit = false;
    for (let len = Math.min(4, words.length - i); len > 0 && !hit; len--) {
      const typed = words.slice(i, i + len).join(" ");
      // The exact words come first, so "lotus" or "mercedes" is never treated as a plural.
      const key = [typed, ...otherNumber(typed)].find((k) => Object.hasOwn(topics, k) || Object.hasOwn(catalog.aliases, k));
      if (!key) continue;
      if (Object.hasOwn(topics, key)) topic = topics[key];
      else groups.push({ phrase: typed, tags: catalog.aliases[key] });
      i += len;
      hit = true;
    }
    if (!hit) {
      if (!STOP.has(words[i])) loose.push(words[i]);
      i++;
    }
  }
  const plan = { groups, unmatched: [], topic };
  // "Mini Cooper" is a model: a second marque found in the first one's car names is a name word.
  const marques = groups.filter((g) => g.tags[0].startsWith("marque:"));
  for (const g of marques.slice(1)) {
    const isModel = catalog.cars.some((c) => c.tags.includes(marques[0].tags[0]) && wordIn(g.phrase, false).test(normalize(c.name)));
    if (isModel) {
      groups.splice(groups.indexOf(g), 1);
      loose.push(...g.phrase.split(" "));
    }
  }
  const tagMatched = groups.length > 0 || Boolean(topic);
  let tagged = tagMatched ? select(plan, catalog) : catalog.cars;
  // A car's name beats a loose class tag, as in "Viper GTS" or "Ford GT": the class word becomes a plain word.
  const dropClasses = (wanted) => {
    const classes = groups.filter((g) => g.tags.every((t) => t.startsWith("class:")));
    if (!classes.length) return [];
    const others = { groups: groups.filter((g) => !classes.includes(g)), unmatched: [], topic };
    const pool = others.groups.length || topic ? select(others, catalog) : catalog.cars;
    const found = wanted ?? classes.map((g) => g.phrase);
    if (!found.some((w) => pool.some((c) => wordIn(w, false).test(normalize(c.name))))) return [];
    for (const g of classes) groups.splice(groups.indexOf(g), 1);
    const demoted = classes.flatMap((g) => g.phrase.split(" ")).filter((w) => !STOP.has(w));
    loose.push(...demoted);
    tagged = pool;
    plan.namesOnly = true;
    return demoted;
  };
  if (tagMatched && !tagged.length) dropClasses();
  // Words found in a name or tag claim their cars first, so "red Mustangs" keeps the Mustangs, not "red".
  const named = loose.filter((w) => tagged.some((c) => wordIn(w, true).test(haystack(c).title)));
  const queue = [...named, ...loose.filter((x) => !named.includes(x))];
  const used = [];
  for (let i = 0; i < queue.length; i++) {
    const w = queue[i];
    const fits = () => textFilter(tagged, [...used, w], tagMatched).length > 0;
    if (!fits()) queue.push(...dropClasses([w]));
    if (fits()) used.push(w);
  }
  plan.unmatched = loose.filter((w) => !used.includes(w));
  // "James Bond" is one subject, not the Bond marque plus a stray word.
  const whole = words.filter((w) => !STOP.has(w));
  const onlyMarques = groups.length && groups.every((g) => g.tags[0].startsWith("marque:"));
  if (plan.unmatched.length && onlyMarques && !topic && !plan.namesOnly && catalog.cars.some((c) => phraseIn(whole).test(haystack(c).all))) {
    return { groups: [{ phrase: whole.join(" "), tags: ["text:phrase"], text: whole }], unmatched: [], topic };
  }
  // Used words travel as groups, so they get a chip and survive the removal of another chip.
  // Their "text:" tag matches no facet or intro; select() reads g.text instead.
  groups.push(...loose.filter((w) => used.includes(w)).map((w) => ({ phrase: w, tags: ["text:word"], text: [w] })));
  return plan;
}

// The plural of a singular last word, or the singular of a plural one.
function otherNumber(key) {
  const last = key.split(" ").pop();
  if (last.length < 3 || NO_PLURAL.has(last)) return [];
  const out = [`${key}s`, `${key}es`, key.replace(/y$/, "ies"), key.replace(/ies$/, "y"), key.replace(/es$/, ""), key.replace(/s$/, "")];
  return out.filter((k) => k !== key);
}

const hays = new WeakMap();

// Title is the name and tag values; all adds the blurb.
function haystack(car) {
  if (!hays.has(car)) {
    const title = normalize(`${car.name} . ${car.tags.map((t) => t.split(":")[1]).join(" . ")}`);
    hays.set(car, { title, all: `${title} ${normalize(car.blurb ?? "")}` });
  }
  return hays.get(car);
}

// Whole words, singular or plural. With open, a longer word may start with it, though never a number.
function wordIn(word, open) {
  const forms = word.length > 2 && /[^su]s$/.test(word) ? `(?:${word}|${word.slice(0, -1)})` : word;
  const end = open && word.length > 2 && !/\d/.test(word) ? "" : "(?:e?s)?(?![a-z0-9])";
  return new RegExp(`(?<![a-z0-9])${forms}${end}`);
}

function phraseIn(words) {
  return new RegExp(`(?<![a-z0-9])${words.join("[ -]")}(?![a-z0-9])`);
}

// Once a tag has matched, words filter on names and tags only. With no tag, a lone word searches
// everything, and matches in the name or tags beat mentions in the blurb.
function textFilter(cars, words, narrowing) {
  if (!words.length) return cars;
  const title = words.map((w) => wordIn(w, true));
  const blurb = words.map((w) => wordIn(w, false));
  const phrase = phraseIn(words);
  const inTitle = (c) => title.every((re) => re.test(haystack(c).title));
  if (narrowing) {
    const exact = cars.filter((c) => phrase.test(haystack(c).title));
    return exact.length ? exact : cars.filter(inTitle);
  }
  const anywhere = (c) => title.every((re, i) => re.test(haystack(c).title) || blurb[i].test(haystack(c).all));
  if (words.length === 1) return cars.filter(anywhere);
  const tiers = [
    (c) => phrase.test(haystack(c).title),
    // A lone letter, as in "Cayenne S", may come from the blurb.
    (c) => title.every((re, i) => re.test(haystack(c).title) || (words[i].length === 1 && blurb[i].test(haystack(c).all))),
    (c) => phrase.test(haystack(c).all),
  ];
  for (const tier of tiers) {
    const found = cars.filter(tier);
    if (found.length) return found;
  }
  return cars.filter(anywhere);
}

// A word the search ignored is reported on a chip and stays out of the title.
export function bookTitle(plan) {
  if (!plan.groups.length && !plan.topic) return plan.label;
  const ignored = new Set(plan.unmatched);
  return plan.label.split(" ").filter((w) => !ignored.has(normalize(w))).join(" ");
}

function topicIndex(topics) {
  const out = {};
  for (const [key, t] of Object.entries(topics)) {
    if (t && t.match) for (const m of t.match) out[m] = key;
  }
  return out;
}

// Tags in one facet are OR, different facets are AND. A topic adds its own tag set as one OR group.
export function select(plan, catalog) {
  const facetSets = {};
  for (const g of plan.groups) {
    if (g.text) continue;
    const facet = g.tags[0].split(":")[0] === "builder" ? "designer" : g.tags[0].split(":")[0];
    (facetSets[facet] ??= new Set());
    for (const t of g.tags) facetSets[facet].add(t);
  }
  const sets = Object.values(facetSets);
  if (plan.topic) sets.push(new Set(catalog.topics[plan.topic].tags));
  const words = plan.groups.flatMap((g) => g.text ?? []);
  let cars = sets.length || words.length ? catalog.cars : [];
  cars = cars.filter((c) => sets.every((s) => c.tags.some((t) => s.has(t))));
  cars = textFilter(cars, words, sets.length > 0 || plan.namesOnly);
  return [...cars].sort((a, b) => a.years[0] - b.years[0] || a.sig - b.sig || a.name.localeCompare(b.name));
}

// Chapters: by design house for that topic, by marque for a single country and class is left to decade.
export function chapters(cars, plan, catalog) {
  if (plan.topic && catalog.topics[plan.topic].chapter_by === "house") {
    const houses = catalog.topics.houses;
    const out = Object.entries(houses).map(([key, h]) => ({ key, title: h.name, blurb: h.blurb, source: h.source, cars: [] }));
    for (const c of cars) {
      const chapter = out.find((ch) => c.tags.includes(`designer:${ch.key}`) || c.tags.includes(`builder:${ch.key}`));
      if (chapter) chapter.cars.push(c);
    }
    return out.filter((ch) => ch.cars.length);
  }
  // A car built before a searched decade is filed under that decade, not under its first year.
  const named = plan.groups.flatMap((g) => g.tags).filter((t) => t.startsWith("era:")).map((t) => parseInt(t.slice(4), 10));
  const byDecade = new Map();
  for (const c of cars) {
    let d = Math.floor(c.years[0] / 10) * 10;
    if (named.length && !named.includes(d)) d = Math.min(...named.filter((n) => c.tags.includes(`era:${n}s`)));
    if (!byDecade.has(d)) byDecade.set(d, []);
    byDecade.get(d).push(c);
  }
  return mergeSmall([...byDecade.entries()].sort((a, b) => a[0] - b[0]).map(([d, list]) => ({ decades: [d], cars: list }))).map(({ decades, cars }) => {
    const [first, last] = [decades[0], decades.at(-1)];
    const span = decades.length === 1 ? `${first}s` : `${first}s ${decades.length === 2 ? "and" : "to"} ${last}s`;
    return { key: `${first}s`, title: `The ${span}`, cars };
  });
}

// A chapter of one or two cars leaves a blank page, so it joins its smaller neighbour.
function mergeSmall(chs) {
  for (let i; chs.length > 1 && (i = chs.findIndex((ch) => ch.cars.length < 3)) >= 0;) {
    const left = i === chs.length - 1 || (i > 0 && chs[i - 1].cars.length <= chs[i + 1].cars.length) ? i - 1 : i;
    const [a, b] = chs.slice(left, left + 2);
    chs.splice(left, 2, { decades: [...a.decades, ...b.decades], cars: [...a.cars, ...b.cars] });
  }
  return chs;
}

const ORIGIN_PALETTE = { italy: "italy", germany: "germany", uk: "uk", france: "france", usa: "usa", japan: "japan" };

// Binding color follows national racing colors when a book belongs to one country.
export function palette(cars, plan, catalog) {
  if (plan.topic && catalog.topics[plan.topic].palette) return catalog.topics[plan.topic].palette;
  const origins = new Set(cars.flatMap((c) => c.tags.filter((t) => t.startsWith("origin:")).slice(0, 1)).map((t) => t.split(":")[1]));
  return origins.size === 1 ? ORIGIN_PALETTE[[...origins][0]] ?? "ink" : "ink";
}

// The opening text for a book whose query matches exactly one known subject.
export function intro(plan, catalog) {
  if (plan.topic) return catalog.topics[plan.topic];
  const tags = plan.groups.flatMap((g) => g.tags);
  for (const t of tags) {
    if (plan.groups.length === 1 && catalog.topics.intros[t]) return catalog.topics.intros[t];
    const house = t.startsWith("designer:") && catalog.topics.houses[t.split(":")[1]];
    if (plan.groups.length === 1 && house) return house;
  }
  return null;
}
