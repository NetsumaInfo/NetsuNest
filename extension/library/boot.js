// Applies the last theme before the first paint (no inline scripts in an extension page).
// library.js applies the saved setting again once storage is read.
NestThemes.apply(document.documentElement, NestThemes.pageMode(localStorage.getItem("netsunest-theme") ?? NestThemes.DEFAULT, matchMedia("(prefers-color-scheme: dark)").matches));
