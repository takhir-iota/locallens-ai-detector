const references = [
  ["frame-01.jpg", "Soft architecture", "Study 001"],
  ["frame-07.jpg", "The long crossing", "Archive 1880"],
  ["frame-09.jpg", "Road through red stone", "Field note"],
  ["frame-02.jpg", "After the downpour", "Study 002"],
  ["frame-11.jpg", "Blue wall portrait", "Street portrait"],
  ["frame-08.jpg", "A garden memory", "Archive 1824"],
  ["frame-04.jpg", "Neon weather", "Study 004"],
  ["frame-10.jpg", "Green circle", "Field note"],
  ["frame-12.jpg", "One banana", "Object study"],
  ["frame-03.jpg", "Cloud-room fragment", "Study 003"],
  ["frame-05.jpg", "Synthetic calm", "Study 005"],
  ["frame-06.jpg", "City in cyan", "Study 006"],
];

const gallery = document.querySelector("#gallery");
const sentinel = document.querySelector("#sentinel");
const count = document.querySelector("#image-count");
let cycle = 0;
let loading = false;

function appendBatch() {
  if (loading) return;
  loading = true;
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < references.length; index += 1) {
    const [filename, title, type] = references[(index + cycle * 5) % references.length];
    const figure = document.createElement("figure");
    figure.className = "card";
    figure.innerHTML = `<div class="card-media"><img src="benchmark/assets/${filename}" alt="${title}" loading="lazy" decoding="async"></div><figcaption><span>${title}</span><span>${type} · ${String(cycle * references.length + index + 1).padStart(3, "0")}</span></figcaption>`;
    const image = figure.querySelector("img");
    image.addEventListener("load", () => image.classList.add("loaded"), { once: true });
    fragment.appendChild(figure);
  }
  gallery.appendChild(fragment);
  cycle += 1;
  count.textContent = String(cycle * references.length);
  window.setTimeout(() => { loading = false; }, 180);
}

new IntersectionObserver((entries) => {
  if (entries.some((entry) => entry.isIntersecting)) appendBatch();
}, { rootMargin: "900px 0px" }).observe(sentinel);

appendBatch();
