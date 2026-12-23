// Sets the skin before the first paint (same storage key as useTheme). Keep in step with src/skins/skins.ts.
(function () {
  var colours = { vinyl: "#10151f", headphones: "#eceef3", notebook: "#f3f2ee" };
  var legacy = { dark: "vinyl", light: "notebook" };
  var has = function (o, k) {
    return typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
  };
  var t = null;
  try {
    t = localStorage.getItem("theme");
  } catch (e) {
    /* blocked storage reads as nothing stored */
  }
  if (has(legacy, t)) {
    t = legacy[t];
    try {
      localStorage.setItem("theme", t);
    } catch (e) {
      /* the old name still opens as its skin, just not rewritten */
    }
  }
  if (!has(colours, t)) t = matchMedia("(prefers-color-scheme: dark)").matches ? "vinyl" : "notebook";
  document.documentElement.dataset.theme = t;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", colours[t]);
})();
