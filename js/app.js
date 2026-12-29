import { normalize, parse, select, chapters, palette, intro, bookTitle } from "./search.js";
import { buildPages, fitText } from "./pages.js";

const SHELF = [
  "Italians", "Italian design houses", "90s American muscle", "American sports cars", "Porsche", "Ferrari", "German supercars",
  "British GTs", "Giugiaro", "French", "Japanese", "Film cars", "Poster cars", "Homologation specials", "Rally cars", "Pre-war",
  "Tail fins", "Kei cars", "East bloc", "Le Mans winners", "Glorious failures", "Woodies", "Swedish",
];
// Cloths for books that belong to no one country, taken in turn so neighbours differ.
const CLOTHS = ["ink", "tan", "slate", "plum", "ochre", "teal"];
const shelfCloth = new Map();
const $ = (id) => document.getElementById(id);
const phone = () => matchMedia("(max-width: 900px)").matches;

let catalog;
let pages = [];
let spread = 0;
let turning = false;

function titleCase(s) {
  return s.replace(/\b[a-z]/g, (m) => m.toUpperCase());
}

const flat = (s) => normalize(s).replace(/-/g, " ");
const NAME_FACETS = ["origin", "marque", "designer", "builder", "engine"];

// The spelling the catalog's own car names use, such as BMW, McLaren or Citroën.
function catalogSpelling(phrase) {
  const want = flat(phrase);
  const size = want.split(" ").length;
  for (const c of catalog.cars) {
    const parts = c.name.split(/([ -])/);
    for (let i = 0; i + (size - 1) * 2 < parts.length; i += 2) {
      const found = parts.slice(i, i + size * 2 - 1).join("");
      if (flat(found) === want) return found;
    }
  }
  return null;
}

// Title words take the catalog's spelling where a car name has them, so BMW and BX keep their capitals.
function spellTitle(s) {
  return s.split(" ").map((w) => { const found = catalogSpelling(w); return found && /[A-Z0-9]/.test(found[0]) ? found : titleCase(w); }).join(" ");
}

// Only names get capitals; a subject such as "rally cars" stays as typed.
function chipLabel(phrase, tags) {
  const facet = tags[0].split(":")[0];
  if (facet === "text") return catalogSpelling(phrase) ?? phrase;
  if (!NAME_FACETS.includes(facet)) return phrase;
  const found = catalogSpelling(phrase);
  if (found) return found;
  return phrase.length <= 3 ? phrase.toUpperCase() : titleCase(phrase);
}

function pageEl(page) {
  const el = document.createElement("article");
  el.className = `page ${page?.cls ?? "page-endpaper"}`;
  el.innerHTML = page?.html ?? "";
  if (page?.chapter !== undefined) el.dataset.chapterStart = page.chapter;
  return el;
}

function loadImages(root) {
  for (const img of root.querySelectorAll("img[data-src]")) {
    img.srcset = img.dataset.srcset;
    img.src = img.dataset.src;
    img.removeAttribute("data-src");
  }
}

function preload(from) {
  // Warm the next spread and leaf so turning a page never shows a blank photo.
  const holder = document.createElement("div");
  for (const p of pages.slice(from, from + 4)) holder.append(pageEl(p));
  loadImages(holder);
}

function side(page, where) {
  const el = pageEl(page);
  el.classList.add(`side-${where}`);
  return el;
}

function renderSpread() {
  const book = $("book");
  book.classList.toggle("book-closed", spread === 0);
  book.replaceChildren(side(pages[spread * 2], "left"), side(pages[spread * 2 + 1], "right"));
  loadImages(book);
  fitText(book);
  preload((spread + 1) * 2);
  $("contents").disabled = [pages[spread * 2], pages[spread * 2 + 1]].some((p) => p?.cls === "page-title");
  $("prev").disabled = spread === 0;
  $("next").disabled = (spread + 1) * 2 >= pages.length;
  $("position").textContent = `Pages ${spread * 2 + 1}–${spread * 2 + 2} of ${pages.length}`;
}

function renderPhone() {
  const book = $("book");
  // Blank endpapers exist to keep facing pairs aligned, which a scrolling page does not need.
  book.classList.remove("book-closed");
  book.replaceChildren(...pages.filter((p) => !p.cls.startsWith("page-endpaper")).map((p) => pageEl(p)));
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { loadImages(e.target); seen.unobserve(e.target); }
  }, { rootMargin: "600px" });
  book.querySelectorAll(".page").forEach((el) => seen.observe(el));
  $("contents").disabled = false;
  $("position").textContent = `${pages.length} pages`;
}

function turn(dir) {
  if (phone() || turning) return;
  const target = spread + dir;
  if (target < 0 || target * 2 >= pages.length) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    spread = target;
    renderSpread();
    return;
  }
  turning = true;
  const book = $("book");
  const forward = dir > 0;
  const under = forward
    ? [side(pages[spread * 2], "left"), side(pages[target * 2 + 1], "right")]
    : [side(pages[target * 2], "left"), side(pages[spread * 2 + 1], "right")];
  const leaf = document.createElement("div");
  leaf.className = `leaf ${forward ? "leaf-forward" : "leaf-back"}`;
  const front = pageEl(forward ? pages[spread * 2 + 1] : pages[spread * 2]);
  const back = pageEl(forward ? pages[target * 2] : pages[target * 2 + 1]);
  front.classList.add("leaf-front");
  back.classList.add("leaf-back-face");
  leaf.append(front, back);
  book.replaceChildren(...under, leaf);
  book.classList.toggle("book-closed", target === 0);
  loadImages(book);
  fitText(book);
  leaf.addEventListener("animationend", () => {
    spread = target;
    turning = false;
    renderSpread();
  }, { once: true });
}

function goToChapter(chapter) {
  if (phone()) {
    $("book").querySelector(`[data-chapter-start="${chapter}"]`)?.scrollIntoView();
  } else if (!turning) {
    spread = Math.floor(pages.findIndex((p) => p.chapter === chapter) / 2);
    renderSpread();
  }
}

function goToContents() {
  if (phone()) {
    $("book").querySelector(".page-title")?.scrollIntoView();
  } else if (!turning) {
    spread = Math.floor(pages.findIndex((p) => p.cls === "page-title") / 2);
    renderSpread();
  }
}

function layout() {
  if (!pages.length) return;
  if (phone()) renderPhone();
  else renderSpread();
}

function showChips(plan) {
  const chips = $("chips");
  chips.replaceChildren();
  const add = (label, remove) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.textContent = label;
    b.title = "Remove this from the book";
    b.addEventListener("click", remove);
    chips.append(b);
  };
  const rebuild = (nextPlan) => {
    // The title and link follow what is left, so a reload shows this same book.
    nextPlan.label = [nextPlan.topic && catalog.topics[nextPlan.topic].title, ...nextPlan.groups.map((g) => g.phrase), ...nextPlan.unmatched].filter(Boolean).join(" ");
    history.pushState(null, "", nextPlan.label ? `#${encodeURIComponent(nextPlan.label)}` : location.pathname);
    openPlan(nextPlan);
  };
  if (plan.topic) add(catalog.topics[plan.topic].title, () => rebuild({ ...plan, topic: null }));
  plan.groups.forEach((g, i) => add(chipLabel(g.phrase, g.tags), () => rebuild({ ...plan, groups: plan.groups.filter((_, j) => j !== i) })));
  for (const w of plan.unmatched) {
    const s = document.createElement("span");
    s.className = "chip chip-ignored";
    const word = catalogSpelling(w) ?? w;
    s.textContent = plan.groups.length || plan.topic ? `ignored: ${word}` : `text search: ${word}`;
    chips.append(s);
  }
}

function openPlan(plan) {
  // A turn in progress when the book changes never finishes, so it must not hold the lock.
  turning = false;
  const cars = select(plan, catalog);
  if (!cars.length) {
    $("message").textContent = plan.groups.length || plan.topic || plan.unmatched.length
      ? "Nothing in the catalog matches that yet. Try fewer words, or one of the books below."
      : "Type a subject, or take a book from the shelf.";
    closeReader();
    return;
  }
  const chs = chapters(cars, plan, catalog);
  const title = plan.topic ? catalog.topics[plan.topic].title : spellTitle(bookTitle(plan));
  pages = buildPages(title, chs, intro(plan, catalog), cars.length);
  spread = 0;
  $("message").textContent = "";
  const binding = palette(cars, plan, catalog);
  $("reader").dataset.palette = binding;
  // A mixed book keeps the cloth of the spine it was pulled from.
  $("reader").dataset.cloth = binding === "ink" ? shelfCloth.get(plan.label) ?? "" : "";
  $("library").hidden = true;
  $("reader").hidden = false;
  showChips(plan);
  layout();
  scrollTo(0, 0);
}

function openBook(phrase) {
  const plan = parse(phrase, catalog);
  plan.label = phrase;
  const hash = `#${encodeURIComponent(phrase)}`;
  if (location.hash !== hash) history.pushState(null, "", hash);
  openPlan(plan);
}

function closeReader() {
  turning = false;
  $("reader").hidden = true;
  $("library").hidden = false;
  pages = [];
  $("book").replaceChildren();
}

function fillShelf() {
  const waiting = SHELF.map((label) => {
    const plan = parse(label, catalog);
    const cars = select(plan, catalog);
    return { label, n: cars.length, pal: cars.length ? palette(cars, plan, catalog) : "ink" };
  }).filter((book) => book.n);
  const counts = waiting.map((book) => Math.sqrt(book.n));
  const least = Math.min(...counts);
  const range = Math.max(...counts) - least || 1;
  // The American and Japanese creams look alike, so they count as one cloth.
  const colour = (book) => (book.pal === "usa" || book.pal === "japan" ? "cream" : book.pal);
  let last = "";
  let mixed = 0;
  while (waiting.length) {
    const at = waiting.findIndex((book) => book.pal === "ink" || colour(book) !== last);
    const [{ label, n, pal, ...rest }] = waiting.splice(Math.max(at, 0), 1);
    last = colour({ pal, ...rest });
    const b = document.createElement("button");
    b.type = "button";
    b.className = "spine";
    b.dataset.palette = pal;
    if (pal === "ink") {
      b.dataset.cloth = CLOTHS[mixed++ % CLOTHS.length];
      shelfCloth.set(label, b.dataset.cloth);
    }
    // Square root spreads the heights across books of a few cars and of a few hundred.
    b.style.height = `${Math.round(250 + ((Math.sqrt(n) - least) / range) * 130)}px`;
    b.innerHTML = `<span class="spine-title">${label}</span><span class="spine-count">${n}</span>`;
    b.addEventListener("click", () => openBook(label));
    $("shelf").append(b);
  }
  shelfArrows();
}

// The shelf runs past the window: its cut edge fades, and arrows walk along it.
function shelfArrows() {
  const shelf = $("shelf");
  const nav = document.createElement("div");
  nav.className = "shelf-nav";
  const [back, on] = [["left", -1, "\u2039"], ["right", 1, "\u203a"]].map(([name, dir, glyph]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = glyph;
    b.setAttribute("aria-label", `Scroll the shelf ${name}`);
    b.addEventListener("click", () => {
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      shelf.scrollBy({ left: dir * shelf.clientWidth * 0.8, behavior: still ? "auto" : "smooth" });
    });
    nav.append(b);
    return b;
  });
  shelf.before(nav);
  const update = () => {
    const max = shelf.scrollWidth - shelf.clientWidth;
    back.disabled = shelf.scrollLeft <= 1;
    on.disabled = shelf.scrollLeft >= max - 1;
    nav.style.visibility = max > 1 ? "" : "hidden";
    shelf.classList.toggle("more-left", !back.disabled);
    shelf.classList.toggle("more-right", !on.disabled);
  };
  shelf.addEventListener("scroll", update, { passive: true });
  new ResizeObserver(update).observe(shelf);
}

function fromHash() {
  let phrase = "";
  try {
    phrase = decodeURIComponent(location.hash.slice(1));
  } catch {
    // A mangled link should land on the shelf, not break the page.
  }
  if (phrase) openBook(phrase);
  else closeReader();
}

async function main() {
  catalog = await (await fetch("data/catalog.json", { cache: "no-cache" })).json();
  fillShelf();
  $("search").addEventListener("submit", (e) => {
    e.preventDefault();
    const phrase = $("q").value.trim();
    if (phrase) openBook(phrase);
  });
  $("close").addEventListener("click", () => history.pushState(null, "", location.pathname) || closeReader());
  $("book").addEventListener("click", (e) => {
    const link = e.target.closest("[data-chapter]");
    if (link) goToChapter(Number(link.dataset.chapter));
  });
  $("contents").addEventListener("click", goToContents);
  $("next").addEventListener("click", () => turn(1));
  $("prev").addEventListener("click", () => turn(-1));
  addEventListener("keydown", (e) => {
    if ($("reader").hidden) return;
    if (e.key === "ArrowRight") turn(1);
    if (e.key === "ArrowLeft") turn(-1);
    if (e.key === "Escape") $("close").click();
  });
  addEventListener("popstate", fromHash);
  matchMedia("(max-width: 900px)").addEventListener("change", layout);
  addEventListener("resize", () => !turning && !phone() && pages.length && fitText($("book")));
  document.fonts?.ready.then(() => pages.length && !phone() && fitText($("book")));
  fromHash();
}

main();
