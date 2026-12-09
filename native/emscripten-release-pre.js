var assert = function (condition, message) {
  if (!condition) throw new Error(message || "Emscripten runtime assertion failed");
};