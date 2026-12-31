-- ================================================================================
-- PROMESAS Y MICROTAREAS (programas traducidos de ejecución finita)
-- ================================================================================
-- La coroutine guarda la continuación; la cola FIFO decide el orden de las
-- reacciones. El traductor invoca drainMicrotasks al finalizar el script.
-- No se simulan temporizadores, red ni un event loop del navegador/Node.
;(function()
  assert(type(J) == "table", "primero carga lua/jsrt.lua")
  if J.asincrona ~= nil then return end
  local estados = setmetatable({}, { __mode = "k" })
  local asincronas = setmetatable({}, { __mode = "k" })
  local pendientesNoManejados = {}
  local cola, primero, ultimo = {}, 1, 0
  local drenando = false
  local marcaEspera = {}
  local metodos = {}
  local meta = { __index = metodos, __name = "Promise" }

  local function enCola(f)
    ultimo = ultimo + 1
    cola[ultimo] = f
  end

  local function estado(p)
    return type(p) == "table" and estados[p] or nil
  end

  local function nueva()
    local p = setmetatable({}, meta)
    estados[p] = { tipo = "pending", reacciones = {}, manejada = false }
    return p
  end

  local function reaccion(t, exito, valor)
    enCola(function() t(exito, valor) end)
  end

  local function terminar(p, exito, valor)
    local s = estado(p)
    if s.tipo ~= "pending" then return end
    s.tipo = exito and "fulfilled" or "rejected"
    s.valor = valor
    if not exito and not s.manejada then pendientesNoManejados[p] = true end
    local rs = s.reacciones
    s.reacciones = {}
    for i = 1, #rs do reaccion(rs[i], exito, valor) end
  end

  local function observar(p, f)
    local s = estado(p)
    if not s then return J._lanzaTypeError("Promise method called on incompatible receiver") end
    s.manejada = true
    pendientesNoManejados[p] = nil
    if s.tipo == "pending" then
      s.reacciones[#s.reacciones + 1] = f
    else
      reaccion(f, s.tipo == "fulfilled", s.valor)
    end
  end

  local function resolve(p, v)
    if p == v then
      local _, err = pcall(J._lanzaTypeError, "Chaining cycle detected for promise")
      terminar(p, false, err)
      return
    end
    local tv = type(v)
    if v ~= J.NULO and (tv == "table" or tv == "function") then
      -- Get(then) es síncrono, pero llamar al thenable se encola.
      -- La adopción de una promesa pendiente/establecida conserva ese turno.
      local leido, thenFn = pcall(J.prop, v, "then")
      if not leido then terminar(p, false, J.errorAJS(thenFn)); return end
      if type(thenFn) == "function" then
        enCola(function()
          local hecho = false
          local aceptar = J.sinReceptor(function(x)
            if hecho then return nil end
            hecho = true
            resolve(p, x)
            return nil
          end)
          local rechazar = J.sinReceptor(function(x)
            if hecho then return nil end
            hecho = true
            terminar(p, false, x)
            return nil
          end)
          local ok, err = pcall(J.aplica, thenFn, v, aceptar, rechazar)
          if not ok and not hecho then rechazar(J.errorAJS(err)) end
        end)
        return
      end
    end
    terminar(p, true, v)
  end

  local function promiseResolve(v)
    if estado(v) then return v end
    local p = nueva()
    resolve(p, v)
    return p
  end

  metodos["then"] = function(p, onFulfilled, onRejected)
    local hijo = nueva()
    observar(p, function(exito, valor)
      local f
      if exito then f = onFulfilled else f = onRejected end
      if type(f) ~= "function" then
        if exito then resolve(hijo, valor) else terminar(hijo, false, valor) end
        return
      end
      local ok, r = pcall(f, valor)
      if ok then resolve(hijo, r) else terminar(hijo, false, J.errorAJS(r)) end
    end)
    return hijo
  end

  function metodos.catch(p, onRejected)
    return metodos["then"](p, nil, onRejected)
  end

  -- No se devuelve una promesa vacía para operaciones faltantes: su uso
  -- falla explícitamente, incluidos aliases que el emisor no puede detectar.
  local function noSoportado(nombre)
    return J.sinReceptor(function()
      error("Promise." .. nombre .. " todavía no soportado por JS→Lua", 0)
    end)
  end
  metodos.finally = noSoportado("prototype.finally")

  J.Promise = {
    resolve = function(C, v)
      if C ~= J.Promise then return J._lanzaTypeError("Promise.resolve called on incompatible constructor") end
      return promiseResolve(v)
    end,
    reject = function(C, v)
      if C ~= J.Promise then return J._lanzaTypeError("Promise.reject called on incompatible constructor") end
      local p = nueva(); terminar(p, false, v); return p
    end,
    all = noSoportado("all"), allSettled = noSoportado("allSettled"),
    race = noSoportado("race"), any = noSoportado("any"),
    withResolvers = noSoportado("withResolvers"), try = noSoportado("try"),
  }
  _G.Promise = J.Promise

  function J.nuevaPromesa(executor)
    if type(executor) ~= "function" then
      return J._lanzaTypeError("Promise resolver is not a function")
    end
    local p, hecho = nueva(), false
    local aceptar = J.sinReceptor(function(v)
      if hecho then return nil end
      hecho = true
      resolve(p, v)
      return nil
    end)
    local rechazar = J.sinReceptor(function(v)
      if hecho then return nil end
      hecho = true
      terminar(p, false, v)
      return nil
    end)
    local ok, err = pcall(executor, aceptar, rechazar)
    if not ok and not hecho then rechazar(J.errorAJS(err)) end
    return p
  end

  function J.esPromesa(p) return estado(p) ~= nil end
  function J.esAsincrona(f) return asincronas[f] ~= nil end

  -- await siempre cede, incluso con un escalar; nil y false son legítimos.
  function J.espera(v)
    local ok, r = coroutine.yield(marcaEspera, promiseResolve(v))
    if not ok then error(r, 0) end
    return r
  end

  function J.asincrona(f, aridad)
    local function iniciar(...)
      local resultado = nueva()
      local hilo = coroutine.create(f)
      local function paso(...)
        local ok, a, b = coroutine.resume(hilo, ...)
        if not ok then
          terminar(resultado, false, J.errorAJS(a))
        elseif coroutine.status(hilo) == "dead" then
          resolve(resultado, a)
        elseif a == marcaEspera and estado(b) then
          observar(b, paso)
        else
          terminar(resultado, false, "cesión desconocida dentro de una función async")
        end
      end
      paso(...)
      return resultado
    end
    asincronas[iniciar] = aridad or 0
    return iniciar
  end

  -- Conservar el prelude síncrono byte a byte. Sólo el módulo opcional añade
  -- la intercepción de constructores, instanceof, typeof y metadatos async.
  local nuevo, instanceOf = J.nuevo, J.instanceOf
  local tipoDe, prop, met = J.tipoDe, J.prop, J.met
  J.nuevo = function(C, ...)
    if C == J.Promise then return J.nuevaPromesa(...) end
    if J.esAsincrona(C) then return J._lanzaTypeError("async function is not a constructor") end
    return nuevo(C, ...)
  end
  J.new = J.nuevo
  J.instanceOf = function(x, C)
    if C == J.Promise then return J.esPromesa(x) end
    return instanceOf(x, C)
  end
  J.instanceof = J.instanceOf
  J.tipoDe = function(x)
    if x == J.Promise then return "function" end
    return tipoDe(x)
  end
  J.typeof = J.tipoDe
  J.prop = function(o, k)
    if k == "length" and J.esAsincrona(o) then return asincronas[o] end
    return prop(o, k)
  end
  J.get = J.prop
  J.met = function(o, k)
    if k == "length" and J.esAsincrona(o) then return asincronas[o] end
    return met(o, k)
  end

  function J.queueMicrotask(f)
    if type(f) ~= "function" then return J._lanzaTypeError("microtask callback is not a function") end
    enCola(f)
    return nil
  end
  _G.queueMicrotask = J.queueMicrotask

  function J.drainMicrotasks()
    if drenando then error("checkpoint de microtareas reentrante", 0) end
    drenando = true
    local ok, err = pcall(function()
      local pasos = 0
      while primero <= ultimo do
        pasos = pasos + 1
        if pasos > 100000 then error("presupuesto de microtareas JavaScript excedido", 0) end
        local f = cola[primero]
        cola[primero] = nil
        primero = primero + 1
        f()
      end
      for p in pairs(pendientesNoManejados) do
        -- Node termina con código no-cero tras el checkpoint.
        error("Unhandled promise rejection: " .. J.str(estado(p).valor), 0)
      end
    end)
    cola, primero, ultimo = {}, 1, 0
    pendientesNoManejados = {}
    drenando = false
    if not ok then error(err, 0) end
  end
end)()

