--[[
  Contenido de la página, en español.
  La romanización (jyutping) es el texto principal; no hay caracteres chinos.
]]

local data = {}

-- Cinco alturas de referencia: 1 es lo más grave, 5 lo más agudo.
data.tones = {
  {
    tone = 1, name = "Nivelado agudo", jyut = "si1", ipa = "˥",
    start = 5, finish = 5, family = "nivelados",
    note = "Se queda en el peldaño más alto, sin moverse.",
    word = "poema",
  },
  {
    tone = 2, name = "Ascendente agudo", jyut = "si2", ipa = "˧˥",
    start = 3, finish = 5, family = "ascendentes",
    note = "Sale del centro y sube dos peldaños.",
    word = "historia",
  },
  {
    tone = 3, name = "Nivelado medio", jyut = "si3", ipa = "˧",
    start = 3, finish = 3, family = "nivelados",
    note = "Una línea recta en mitad de tu registro.",
    word = "probar",
  },
  {
    tone = 4, name = "Descendente grave", jyut = "si4", ipa = "˨˩",
    start = 2, finish = 1, family = "descendente",
    note = "Ya está abajo y todavía cae un peldaño más.",
    word = "tiempo",
  },
  {
    tone = 5, name = "Ascendente grave", jyut = "si5", ipa = "˨˧",
    start = 2, finish = 3, family = "ascendentes",
    note = "Empieza bajo y sube un solo peldaño.",
    word = "mercado",
  },
  {
    tone = 6, name = "Nivelado grave", jyut = "si6", ipa = "˨",
    start = 2, finish = 2, family = "nivelados",
    note = "Plano, pero en la parte baja de la voz.",
    word = "asunto",
  },
}

data.families = {
  { name = "Nivelados", tones = "1 · 3 · 6", list = { 1, 3, 6 },
    text = "Se quedan en una altura fija. Lo único que cambia es lo alto que estés." },
  { name = "Ascendentes", tones = "2 · 5", list = { 2, 5 },
    text = "Suben. El 2 arranca en el medio; el 5, en lo grave." },
  { name = "Descendente", tones = "4", list = { 4 },
    text = "El único que baja, y también el más grave de los seis." },
}

-- La misma sílaba, seis palabras corrientes.
data.words = {
  { jyut = "fan1", tone = 1, meaning = "dividir" },
  { jyut = "fan2", tone = 2, meaning = "harina" },
  { jyut = "fan3", tone = 3, meaning = "instruir" },
  { jyut = "fan4", tone = 4, meaning = "arder" },
  { jyut = "fan5", tone = 5, meaning = "esforzarse" },
  { jyut = "fan6", tone = 6, meaning = "una porción" },
}

data.questions = {
  { q = "¿Qué tono sube desde la parte grave de la voz?",
    a = "El 5, ascendente grave: arranca en el peldaño 2 y sube al 3.",
    options = { "1", "3", "5", "6" } },
  { q = "¿Cuál es el tono más grave de los seis?",
    a = "El 4, descendente grave: parte del 2 y cae al 1.",
    options = { "2", "3", "4", "6" } },
  { q = "¿Qué dos tonos se quedan planos?",
    a = "El 1 y el 6: nivelado agudo y nivelado grave.",
    options = { "1 y 6", "2 y 4", "2 y 5", "3 y 6" } },
  { q = "Los tonos 2 y 5 suben los dos. ¿Qué los distingue?",
    a = "El punto de partida: el 2 sale del medio, el 5 de lo grave.",
    options = { "La duración", "La altura inicial", "La vocal", "Nada" } },
}

return data
