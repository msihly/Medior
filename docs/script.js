const AUTOPLAY_MS = 6000;

const isReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const lightbox = document.querySelector(".lightbox");
const lightboxCaption = lightbox.querySelector(".lightbox-caption");
const lightboxImage = lightbox.querySelector(".lightbox-image");
const schedulers = [];
const viewCallbacks = new Map();

const scheduleAll = () => {
  for (const schedule of schedulers) schedule();
};

const closeLightbox = () => {
  lightbox.hidden = true;
  lightboxImage.removeAttribute("src");
  document.body.classList.remove("is-locked");
  scheduleAll();
};

const openLightbox = (link) => {
  lightboxImage.src = link.getAttribute("href");
  lightboxImage.alt = link.dataset.caption;
  lightboxCaption.textContent = link.dataset.caption;
  lightbox.hidden = false;
  document.body.classList.add("is-locked");
  scheduleAll();
};

lightbox.addEventListener("click", closeLightbox);

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !lightbox.hidden) closeLightbox();
});

document.querySelector(".hero-shot").addEventListener("click", (event) => {
  event.preventDefault();
  openLightbox(event.currentTarget);
});

for (const carousel of document.querySelectorAll(".carousel")) {
  const caption = carousel.querySelector(".caption");
  const dotList = carousel.querySelector(".dots");
  const slides = [...carousel.querySelectorAll(".slide")];

  let activeIndex = 0;
  let isHovered = false;
  let isInView = false;
  let timer = null;

  const schedule = () => {
    clearTimeout(timer);

    if (isReducedMotion || slides.length < 2 || isHovered || !isInView || !lightbox.hidden) return;

    timer = setTimeout(() => show((activeIndex + 1) % slides.length), AUTOPLAY_MS);
  };

  const show = (index) => {
    activeIndex = index;

    slides.forEach((slide, slideIndex) => {
      const distance = (slideIndex - index + slides.length) % slides.length;
      const offset = distance > slides.length / 2 ? distance - slides.length : distance;

      slide.classList.toggle("is-active", offset === 0);
      slide.classList.toggle("is-next", offset === 1);
      slide.classList.toggle("is-prev", offset === -1);
    });

    for (const [dotIndex, dot] of [...dotList.children].entries())
      dot.classList.toggle("is-active", dotIndex === index);

    caption.textContent = slides[index].dataset.caption;

    if (!isReducedMotion)
      caption.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: "ease-in-out" });

    schedule();
  };

  slides.forEach((slide, index) => {
    const dot = document.createElement("button");

    dot.className = "dot";
    dot.type = "button";
    dot.setAttribute("aria-label", `Show ${slide.dataset.caption}`);
    dot.addEventListener("click", () => show(index));
    dotList.append(dot);

    slide.addEventListener("click", (event) => {
      event.preventDefault();

      if (index === activeIndex) openLightbox(slide);
      else show(index);
    });
  });

  carousel.addEventListener("mouseenter", () => {
    isHovered = true;
    schedule();
  });

  carousel.addEventListener("mouseleave", () => {
    isHovered = false;
    schedule();
  });

  viewCallbacks.set(carousel.closest(".feature"), (isVisible) => {
    isInView = isVisible;
    schedule();
  });

  dotList.hidden = slides.length < 2;
  schedulers.push(schedule);

  show(0);
}

const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) entry.target.classList.add("is-visible");

      viewCallbacks.get(entry.target)?.(entry.isIntersecting);
    }
  },
  { threshold: 0.25 },
);

for (const feature of document.querySelectorAll(".feature")) observer.observe(feature);

if (!isReducedMotion) {
  const hero = document.querySelector(".hero");

  let isQueued = false;
  let lastScroll = 0;

  const updateScroll = () => {
    const scroll = Math.min(window.scrollY, hero.offsetHeight);

    isQueued = false;

    if (scroll === lastScroll) return;

    lastScroll = scroll;
    document.documentElement.style.setProperty("--scroll", String(scroll));
  };

  window.addEventListener(
    "scroll",
    () => {
      if (isQueued) return;

      isQueued = true;
      requestAnimationFrame(updateScroll);
    },
    { passive: true },
  );
}
