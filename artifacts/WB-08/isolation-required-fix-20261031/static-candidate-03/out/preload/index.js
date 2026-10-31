"use strict";
const electron = require("electron");
function getEnumValues(entries) {
  const numericValues = Object.values(entries).filter((v) => typeof v === "number");
  const values = Object.entries(entries).filter(([k, _]) => numericValues.indexOf(+k) === -1).map(([_, v]) => v);
  return values;
}
function joinValues(array2, separator = "|") {
  return array2.map((val) => stringifyPrimitive(val)).join(separator);
}
function jsonStringifyReplacer(_, value) {
  if (typeof value === "bigint")
    return value.toString();
  return value;
}
function cached(getter) {
  return {
    get value() {
      {
        const value = getter();
        Object.defineProperty(this, "value", { value });
        return value;
      }
    }
  };
}
function nullish(input) {
  return input === null || input === void 0;
}
function cleanRegex(source) {
  const start = source.startsWith("^") ? 1 : 0;
  const end = source.endsWith("$") ? source.length - 1 : source.length;
  return source.slice(start, end);
}
function floatSafeRemainder(val, step) {
  const ratio = val / step;
  const roundedRatio = Math.round(ratio);
  const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(ratio), 1);
  if (Math.abs(ratio - roundedRatio) < tolerance)
    return 0;
  return ratio - roundedRatio;
}
function assignProp(target, prop, value) {
  Object.defineProperty(target, prop, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}
function mergeDefs(...defs) {
  const mergedDescriptors = {};
  for (const def of defs) {
    const descriptors = Object.getOwnPropertyDescriptors(def);
    Object.assign(mergedDescriptors, descriptors);
  }
  return Object.defineProperties({}, mergedDescriptors);
}
function esc(str) {
  return JSON.stringify(str);
}
function slugify(input) {
  return input.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
}
const captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {
};
function isObject(data) {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}
const allowsEval = /* @__PURE__ */ cached(() => {
  if (globalConfig.jitless) {
    return false;
  }
  if (typeof navigator !== "undefined" && navigator?.userAgent?.includes("Cloudflare")) {
    return false;
  }
  try {
    const F = Function;
    new F("");
    return true;
  } catch (_) {
    return false;
  }
});
function isPlainObject(o) {
  if (isObject(o) === false)
    return false;
  const ctor = o.constructor;
  if (ctor === void 0)
    return true;
  if (typeof ctor !== "function")
    return true;
  const prot = ctor.prototype;
  if (isObject(prot) === false)
    return false;
  if (Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false) {
    return false;
  }
  return true;
}
function shallowClone(o) {
  if (isPlainObject(o))
    return { ...o };
  if (Array.isArray(o))
    return [...o];
  if (o instanceof Map)
    return new Map(o);
  if (o instanceof Set)
    return new Set(o);
  return o;
}
const propertyKeyTypes = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function clone(inst, def, params) {
  const cl = new inst._zod.constr(def ?? inst._zod.def);
  if (!def || params?.parent)
    cl._zod.parent = inst;
  return cl;
}
function normalizeParams(_params) {
  const params = _params;
  if (!params)
    return {};
  if (typeof params === "string")
    return { error: () => params };
  if (params?.message !== void 0) {
    if (params?.error !== void 0)
      throw new Error("Cannot specify both `message` and `error` params");
    params.error = params.message;
  }
  delete params.message;
  if (typeof params.error === "string")
    return { ...params, error: () => params.error };
  return params;
}
function stringifyPrimitive(value) {
  if (typeof value === "bigint")
    return value.toString() + "n";
  if (typeof value === "string")
    return `"${value}"`;
  return `${value}`;
}
function optionalKeys(shape) {
  return Object.keys(shape).filter((k) => {
    return shape[k]._zod.optin !== void 0 && shape[k]._zod.optout === "optional";
  });
}
const NUMBER_FORMAT_RANGES = /* @__PURE__ */ (() => ({
  safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
  float32: [-34028234663852886e22, 34028234663852886e22],
  float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
}))();
function pick(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".pick() cannot be used on object schemas containing refinements");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const newShape = {};
      for (const key of Reflect.ownKeys(mask)) {
        if (!Object.prototype.hasOwnProperty.call(currDef.shape, key)) {
          throw new Error(`Unrecognized key: "${String(key)}"`);
        }
        if (!mask[key])
          continue;
        assignProp(newShape, key, currDef.shape[key]);
      }
      assignProp(this, "shape", newShape);
      return newShape;
    },
    checks: []
  });
  return clone(schema, def);
}
function omit(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".omit() cannot be used on object schemas containing refinements");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const newShape = { ...schema._zod.def.shape };
      for (const key of Reflect.ownKeys(mask)) {
        if (!Object.prototype.hasOwnProperty.call(currDef.shape, key)) {
          throw new Error(`Unrecognized key: "${String(key)}"`);
        }
        if (!mask[key])
          continue;
        delete newShape[key];
      }
      assignProp(this, "shape", newShape);
      return newShape;
    },
    checks: []
  });
  return clone(schema, def);
}
function extend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to extend: expected a plain object");
  }
  const checks = schema._zod.def.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    const existingShape = schema._zod.def.shape;
    for (const key of Reflect.ownKeys(shape)) {
      if (Object.getOwnPropertyDescriptor(existingShape, key) !== void 0) {
        throw new Error("Cannot overwrite keys on object schemas containing refinements. Use `.safeExtend()` instead.");
      }
    }
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const _shape = { ...schema._zod.def.shape, ...shape };
      assignProp(this, "shape", _shape);
      return _shape;
    }
  });
  return clone(schema, def);
}
function safeExtend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to safeExtend: expected a plain object");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const _shape = { ...schema._zod.def.shape, ...shape };
      assignProp(this, "shape", _shape);
      return _shape;
    }
  });
  return clone(schema, def);
}
function merge(a, b) {
  if (!b?._zod?.def) {
    throw new Error("Invalid input to merge: expected an object schema. To merge a plain shape, use `.extend()`.");
  }
  if (a._zod.def.checks?.length) {
    throw new Error(".merge() cannot be used on object schemas containing refinements. Use .safeExtend() instead.");
  }
  const def = mergeDefs(a._zod.def, {
    get shape() {
      const _shape = { ...a._zod.def.shape, ...b._zod.def.shape };
      assignProp(this, "shape", _shape);
      return _shape;
    },
    get catchall() {
      return b._zod.def.catchall;
    },
    checks: b._zod.def.checks ?? []
  });
  return clone(a, def);
}
function partial(Class, schema, mask, name = "partial") {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(`.${name}() cannot be used on object schemas containing refinements`);
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const oldShape = schema._zod.def.shape;
      const shape = { ...oldShape };
      if (mask) {
        for (const key of Reflect.ownKeys(mask)) {
          if (!Object.prototype.hasOwnProperty.call(oldShape, key)) {
            throw new Error(`Unrecognized key: "${String(key)}"`);
          }
          if (!mask[key])
            continue;
          shape[key] = Class ? new Class({
            type: "optional",
            innerType: oldShape[key]
          }) : oldShape[key];
        }
      } else {
        for (const key of Reflect.ownKeys(oldShape)) {
          shape[key] = Class ? new Class({
            type: "optional",
            innerType: oldShape[key]
          }) : oldShape[key];
        }
      }
      assignProp(this, "shape", shape);
      return shape;
    },
    checks: []
  });
  return clone(schema, def);
}
function required(Class, schema, mask) {
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const oldShape = schema._zod.def.shape;
      const shape = { ...oldShape };
      if (mask) {
        for (const key of Reflect.ownKeys(mask)) {
          if (!Object.prototype.hasOwnProperty.call(shape, key)) {
            throw new Error(`Unrecognized key: "${String(key)}"`);
          }
          if (!mask[key])
            continue;
          shape[key] = new Class({
            type: "nonoptional",
            innerType: oldShape[key]
          });
        }
      } else {
        for (const key of Reflect.ownKeys(oldShape)) {
          shape[key] = new Class({
            type: "nonoptional",
            innerType: oldShape[key]
          });
        }
      }
      assignProp(this, "shape", shape);
      return shape;
    }
  });
  return clone(schema, def);
}
function aborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue !== true) {
      return true;
    }
  }
  return false;
}
function explicitlyAborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue === false) {
      return true;
    }
  }
  return false;
}
function prefixIssues(path, issues) {
  return issues.map((iss) => {
    var _a2;
    (_a2 = iss).path ?? (_a2.path = []);
    iss.path.unshift(path);
    return iss;
  });
}
function unwrapMessage(message) {
  return typeof message === "string" ? message : message?.message;
}
function attachSchema(issues, start, inst) {
  var _a2;
  for (let i = start; i < issues.length; i++) {
    (_a2 = issues[i]).schema ?? (_a2.schema = inst);
  }
}
function finalizeIssue(iss, ctx, config2) {
  var _a2;
  const traits = iss.inst?._zod?.traits;
  if (traits?.has("$ZodType")) {
    if (traits.has("$ZodCheck"))
      (_a2 = iss).schema ?? (_a2.schema = iss.inst);
    else
      iss.schema = iss.inst;
  }
  const schemaError = iss.schema !== iss.inst ? iss.schema?._zod.def?.error : void 0;
  const message = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(schemaError?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config2.customError?.(iss)) ?? unwrapMessage(config2.localeError?.(iss)) ?? "Invalid input";
  const { inst: _inst, schema: _schema, continue: _continue, input: _input, ...rest } = iss;
  rest.path ?? (rest.path = []);
  rest.message = message;
  if (ctx?.reportInput) {
    rest.input = _input;
  }
  return rest;
}
const highSurrogate = /[\uD800-\uDBFF]/;
function codePointLength(str) {
  const units = str.length;
  if (!highSurrogate.test(str))
    return units;
  let count2 = units;
  for (let i = 0; i < units - 1; i++) {
    if ((str.charCodeAt(i) & 64512) === 55296 && (str.charCodeAt(i + 1) & 64512) === 56320) {
      count2--;
      i++;
    }
  }
  return count2;
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function parsedType(data) {
  const t = typeof data;
  switch (t) {
    case "number": {
      return Number.isNaN(data) ? "nan" : "number";
    }
    case "object": {
      if (data === null) {
        return "null";
      }
      if (Array.isArray(data)) {
        return "array";
      }
      const obj = data;
      if (obj && Object.getPrototypeOf(obj) !== Object.prototype && "constructor" in obj && obj.constructor) {
        return obj.constructor.name;
      }
    }
  }
  return t;
}
function issue(...args) {
  const [iss, input, inst] = args;
  if (typeof iss === "string") {
    return {
      message: iss,
      code: "custom",
      input,
      inst
    };
  }
  return { ...iss };
}
function members(proto, table) {
  for (const key in table) {
    const desc = Object.getOwnPropertyDescriptor(table, key);
    if (desc.get)
      Object.defineProperty(proto, key, { ...desc, enumerable: false });
    else
      defineBound(proto, key, desc.value);
  }
}
function own(inst, key, value, enumerable = true) {
  Object.defineProperty(inst, key, { configurable: true, writable: true, enumerable, value });
  return value;
}
function hide(inst, key, value) {
  return own(inst, key, value, false);
}
function defineBound(proto, key, fn) {
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      return this == null ? fn : own(this, key, fn.bind(this));
    },
    set(value) {
      own(this, key, value);
    }
  });
}
function claim(inst, sentinel) {
  const proto = Object.getPrototypeOf(inst);
  return sentinel in proto ? void 0 : proto;
}
let installing;
let broke = false;
const breaker = {
  configurable: true,
  get() {
    broke = true;
    return void 0;
  }
};
function defineLazyInternal(inst, key, compute) {
  const proto = Object.getPrototypeOf(inst._zod);
  if (key in proto && installing !== inst._zod) {
    installing = void 0;
    return;
  }
  installing = inst._zod;
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      Object.defineProperty(this, key, breaker);
      const outer = broke;
      broke = false;
      try {
        const value = compute(this);
        if (broke)
          delete this[key];
        else
          Object.defineProperty(this, key, { configurable: true, writable: true, value });
        broke = broke || outer;
        return value;
      } catch (err) {
        delete this[key];
        broke = broke || outer;
        throw err;
      }
    },
    set(value) {
      Object.defineProperty(this, key, { configurable: true, writable: true, value });
    }
  });
}
function installLazyProp(inst, key, make, enumerable) {
  const proto = claim(inst, key);
  if (!proto)
    return;
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      const desc = { configurable: true, writable: true, enumerable, value: void 0 };
      Object.defineProperty(this, key, desc);
      desc.value = make(this);
      Object.defineProperty(this, key, desc);
      return desc.value;
    },
    set(value) {
      Object.defineProperty(this, key, { configurable: true, writable: true, enumerable, value });
    }
  });
}
const CONSTANT_CATCH = "~constantCatch";
function constantCatch(value) {
  const fn = () => value;
  fn[CONSTANT_CATCH] = true;
  return fn;
}
var _a$1;
const _zodDesc$1 = { value: void 0, enumerable: false };
let _E = "captureStackTrace" in Error ? Error : null;
function newError(Definition) {
  const E = _E;
  if (E) {
    const saved = E.stackTraceLimit;
    if (typeof saved === "number") {
      try {
        E.stackTraceLimit = 0;
      } catch {
        _E = null;
        return new Definition();
      }
      try {
        return new Definition();
      } finally {
        E.stackTraceLimit = saved;
      }
    }
  }
  return new Definition();
}
function $constructor(name, initializer2, proto, params) {
  const zodProto = {};
  function Internals(def) {
    this.def = def;
    this.constr = _;
    this.traits = /* @__PURE__ */ new Set();
  }
  Internals.prototype = zodProto;
  const protoMembers = proto;
  const initialized = protoMembers && /* @__PURE__ */ new WeakSet();
  function init(inst, def) {
    if (!inst._zod) {
      _zodDesc$1.value = new Internals(def);
      try {
        Object.defineProperty(inst, "_zod", _zodDesc$1);
      } finally {
        _zodDesc$1.value = void 0;
      }
    }
    if (inst._zod.traits.has(name)) {
      return;
    }
    inst._zod.traits.add(name);
    initializer2(inst, def);
    if (initialized) {
      const own2 = Object.getPrototypeOf(inst);
      const ctorProto = inst._zod.constr.prototype;
      let up = own2;
      while (up && up !== ctorProto)
        up = Object.getPrototypeOf(up);
      const target = up ?? own2;
      if (!initialized.has(target)) {
        initialized.add(target);
        members(target, protoMembers);
      }
    }
    const proto2 = _.prototype;
    for (const k in proto2) {
      if (!Object.prototype.hasOwnProperty.call(proto2, k))
        continue;
      if (!(k in inst)) {
        inst[k] = proto2[k].bind(inst);
      }
    }
  }
  const Parent = params?.Parent ?? Object;
  class Definition extends Parent {
  }
  Object.defineProperty(Definition, "name", { value: name });
  function _(def) {
    const inst = params?.Parent ? newError(Definition) : this;
    init(inst, def);
    const deferred = inst._zod.deferred;
    if (deferred) {
      for (const fn of deferred) {
        fn();
      }
      inst._zod.deferred = void 0;
    }
    const pp = globalThis.__zod_globalConfig?.postProcessor;
    if (pp)
      pp(inst);
    return inst;
  }
  Object.defineProperty(_, "init", { value: init });
  Object.defineProperty(_, Symbol.hasInstance, {
    value: (inst) => {
      if (params?.Parent && inst instanceof params.Parent)
        return true;
      return inst?._zod?.traits?.has(name);
    }
  });
  Object.defineProperty(_, "name", { value: name });
  return _;
}
class $ZodAsyncError extends Error {
  constructor() {
    super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
  }
}
class $ZodEncodeError extends Error {
  constructor(name) {
    super(`Encountered unidirectional transform during encode: ${name}`);
    this.name = "ZodEncodeError";
  }
}
(_a$1 = globalThis).__zod_globalConfig ?? (_a$1.__zod_globalConfig = {});
const globalConfig = globalThis.__zod_globalConfig;
function config(newConfig) {
  if (newConfig)
    Object.assign(globalConfig, newConfig);
  return globalConfig;
}
function _getMessage() {
  const internals = this._zod;
  internals.message ?? (internals.message = JSON.stringify(internals.def, jsonStringifyReplacer, 2));
  return internals.message;
}
function _setMessage(value) {
  this._zod.message = value;
}
const _messageDesc = {
  get: _getMessage,
  set: _setMessage,
  enumerable: true,
  configurable: true
};
const _zodDesc = { value: void 0, enumerable: false };
const _issuesDesc = { value: void 0, enumerable: false };
const _installedToString = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
const initializer$1 = (inst, def) => {
  inst.name = "$ZodError";
  _zodDesc.value = inst._zod;
  Object.defineProperty(inst, "_zod", _zodDesc);
  _issuesDesc.value = def;
  Object.defineProperty(inst, "issues", _issuesDesc);
  _zodDesc.value = void 0;
  _issuesDesc.value = void 0;
  Object.defineProperty(inst, "message", _messageDesc);
  const proto = Object.getPrototypeOf(inst);
  if (!_installedToString.has(proto)) {
    _installedToString.add(proto);
    Object.defineProperty(proto, "toString", {
      configurable: true,
      enumerable: false,
      get() {
        const value = () => this.message;
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
        return value;
      },
      set(value) {
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
      }
    });
  }
};
const $ZodError = $constructor("$ZodError", initializer$1);
const $ZodRealError = $constructor("$ZodError", initializer$1, void 0, {
  Parent: Error
});
function node(obj, key, make) {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) {
    if (key === "__proto__") {
      Object.defineProperty(obj, key, { value: make(), writable: true, enumerable: true, configurable: true });
    } else {
      obj[key] = make();
    }
  }
  return obj[key];
}
function flattenError(error2, mapper = (issue2) => issue2.message) {
  const fieldErrors = {};
  const formErrors = [];
  for (const sub of error2.issues) {
    if (sub.path.length > 0) {
      node(fieldErrors, sub.path[0], () => []).push(mapper(sub));
    } else {
      formErrors.push(mapper(sub));
    }
  }
  return { formErrors, fieldErrors };
}
function formatError(error2, mapper = (issue2) => issue2.message) {
  const fieldErrors = { _errors: [] };
  const processError = (error3, path = []) => {
    for (const issue2 of error3.issues) {
      if (issue2.code === "invalid_union" && issue2.errors.length) {
        issue2.errors.map((issues) => processError({ issues }, [...path, ...issue2.path]));
      } else if (issue2.code === "invalid_key") {
        processError({ issues: issue2.issues }, [...path, ...issue2.path]);
      } else if (issue2.code === "invalid_element") {
        processError({ issues: issue2.issues }, [...path, ...issue2.path]);
      } else {
        const fullpath = [...path, ...issue2.path];
        if (fullpath.length === 0) {
          fieldErrors._errors.push(mapper(issue2));
        } else {
          let curr = fieldErrors;
          let i = 0;
          while (i < fullpath.length) {
            const el = fullpath[i];
            const terminal = i === fullpath.length - 1;
            if (el === "_errors") {
              if (terminal)
                curr._errors.push(mapper(issue2));
              i++;
              continue;
            }
            if (!Object.prototype.hasOwnProperty.call(curr, el)) {
              Object.defineProperty(curr, el, {
                value: { _errors: [] },
                enumerable: true,
                writable: true,
                configurable: true
              });
            }
            const node2 = curr[el];
            if (terminal) {
              node2._errors.push(mapper(issue2));
            }
            curr = node2;
            i++;
          }
        }
      }
    }
  };
  processError(error2);
  return fieldErrors;
}
function finalizeParams(callee, params) {
  return { callee: params?.callee ?? callee, Err: params?.Err };
}
const _parse = (_Err) => {
  const fn = (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
    const result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise) {
      throw new $ZodAsyncError();
    }
    if (result.issues.length) {
      const e = new (_params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, _params?.callee ?? fn);
      throw e;
    }
    return result.value;
  };
  return fn;
};
const _parseAsync = (_Err) => {
  const fn = async (schema, value, _ctx, params) => {
    const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
    let result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise)
      result = await result;
    if (result.issues.length) {
      const e = new (params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, params?.callee ?? fn);
      throw e;
    }
    return result.value;
  };
  return fn;
};
const _safeParse = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise) {
    throw new $ZodAsyncError();
  }
  return result.issues.length ? {
    success: false,
    error: new (_Err ?? $ZodError)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  } : { success: true, data: result.value };
};
const safeParse$1 = /* @__PURE__ */ _safeParse($ZodRealError);
const _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  return result.issues.length ? {
    success: false,
    error: new _Err(result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  } : { success: true, data: result.value };
};
const safeParseAsync$1 = /* @__PURE__ */ _safeParseAsync($ZodRealError);
const _encode = (_Err) => {
  const parse2 = _parse(_Err);
  const fn = (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return parse2(schema, value, ctx, finalizeParams(fn, _params));
  };
  return fn;
};
const _decode = (_Err) => {
  const parse2 = _parse(_Err);
  const fn = (schema, value, _ctx, _params) => {
    return parse2(schema, value, _ctx, finalizeParams(fn, _params));
  };
  return fn;
};
const _encodeAsync = (_Err) => {
  const parseAsync2 = _parseAsync(_Err);
  const fn = async (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return await parseAsync2(schema, value, ctx, finalizeParams(fn, _params));
  };
  return fn;
};
const _decodeAsync = (_Err) => {
  const parseAsync2 = _parseAsync(_Err);
  const fn = async (schema, value, _ctx, _params) => {
    return await parseAsync2(schema, value, _ctx, finalizeParams(fn, _params));
  };
  return fn;
};
const _safeEncode = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParse(_Err)(schema, value, ctx);
};
const _safeDecode = (_Err) => (schema, value, _ctx) => {
  return _safeParse(_Err)(schema, value, _ctx);
};
const _safeEncodeAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParseAsync(_Err)(schema, value, ctx);
};
const _safeDecodeAsync = (_Err) => async (schema, value, _ctx) => {
  return _safeParseAsync(_Err)(schema, value, _ctx);
};
const cuid = /^[cC][0-9a-z]{6,}$/;
const cuid2 = /^[0-9a-z]+$/;
const ulid = /^[0-7][0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{25}$/;
const xid = /^[0-9a-vA-V]{20}$/;
const ksuid = /^[A-Za-z0-9]{27}$/;
const nanoid = /^[a-zA-Z0-9_-]{21}$/;
function nanoidOfLength(length) {
  return new RegExp(`^[a-zA-Z0-9_-]{${length}}$`);
}
const duration = /^P(?:(\d+W)|(?!.*W)(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+([.,]\d+)?S)?)?)$/;
const guid = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
const uuid$2 = (version2) => {
  if (!version2)
    return /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;
  return new RegExp(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-${version2}[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})$`);
};
const email = /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
const _emoji$1 = `^[\\p{Extended_Pictographic}\\p{Emoji_Component}]+$`;
function emoji() {
  return new RegExp(_emoji$1, "u");
}
const ipv4 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
const ipv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;
const cidrv4 = /^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/([0-9]|[1-2][0-9]|3[0-2])$/;
const cidrv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
const base64 = /^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$/;
const base64url = /^[A-Za-z0-9_-]*$/;
const httpProtocol = /^https?$/;
const e164 = /^\+[1-9]\d{6,14}$/;
const dateSource = `(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))`;
function anchor(source) {
  return new RegExp(`^${source}$`);
}
const date = /* @__PURE__ */ anchor(dateSource);
function timeSource(args) {
  const hhmm = `(?:[01]\\d|2[0-3]):[0-5]\\d`;
  const regex = typeof args.precision === "number" ? args.precision === -1 ? `${hhmm}` : args.precision === 0 ? `${hhmm}:[0-5]\\d` : `${hhmm}:[0-5]\\d\\.\\d{${args.precision}}` : args.seconds ? `${hhmm}:[0-5]\\d(?:\\.\\d+)?` : `${hhmm}(?::[0-5]\\d(?:\\.\\d+)?)?`;
  return regex;
}
function time(args) {
  return new RegExp(`^${timeSource(args)}$`);
}
function datetime$1(args) {
  const opts = ["Z"];
  if (args.offset)
    opts.push(`([+-](?:[01]\\d|2[0-3]):[0-5]\\d)`);
  const qualified = `${timeSource({ precision: args.precision, seconds: true })}(?:${opts.join("|")})`;
  const timeRegex = args.local ? `${qualified}|${timeSource({ precision: args.precision })}` : qualified;
  return new RegExp(`^${dateSource}T(?:${timeRegex})$`);
}
const string$1 = (params) => {
  const regex = params ? `[\\s\\S]{${params?.minimum ?? 0},${params?.maximum ?? ""}}` : `[\\s\\S]*`;
  return new RegExp(`^${regex}$`);
};
const integer = /^-?\d+$/;
const number$1 = /^-?\d+(?:\.\d+)?$/;
const boolean$1 = /^(?:true|false)$/i;
const _null$2 = /^null$/i;
const lowercase = /^[^A-Z]*$/;
const uppercase = /^[^a-z]*$/;
const $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
  var _a2;
  inst._zod ?? (inst._zod = {});
  inst._zod.def = def;
  (_a2 = inst._zod).onattach ?? (_a2.onattach = []);
});
const _whenHasLength = (payload) => {
  const val = payload.value;
  return !nullish(val) && val.length !== void 0;
};
const numericOriginMap = {
  number: "number",
  bigint: "bigint",
  object: "date"
};
const $ZodCheckLessThan = /* @__PURE__ */ $constructor("$ZodCheckLessThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    const curr = (def.inclusive ? bag.maximum : bag.exclusiveMaximum) ?? Number.POSITIVE_INFINITY;
    if (def.value < curr) {
      if (def.inclusive)
        bag.maximum = def.value;
      else
        bag.exclusiveMaximum = def.value;
    }
  });
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value <= def.value : payload.value < def.value) {
      return;
    }
    payload.issues.push({
      origin: numericOriginMap[typeof payload.value] ?? origin,
      code: "too_big",
      maximum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
const $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    const curr = (def.inclusive ? bag.minimum : bag.exclusiveMinimum) ?? Number.NEGATIVE_INFINITY;
    if (def.value > curr) {
      if (def.inclusive)
        bag.minimum = def.value;
      else
        bag.exclusiveMinimum = def.value;
    }
  });
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value >= def.value : payload.value > def.value) {
      return;
    }
    payload.issues.push({
      origin: numericOriginMap[typeof payload.value] ?? origin,
      code: "too_small",
      minimum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
const $ZodCheckMultipleOf = /* @__PURE__ */ $constructor("$ZodCheckMultipleOf", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.onattach.push((inst2) => {
    var _a2;
    (_a2 = inst2._zod.bag).multipleOf ?? (_a2.multipleOf = def.value);
  });
  inst._zod.check = (payload) => {
    if (typeof payload.value !== typeof def.value)
      throw new Error("Cannot mix number and bigint in multiple_of check.");
    const isMultiple = typeof payload.value === "bigint" ? (
      // `value % 0n` throws, and nothing is a multiple of zero — the number branch already fails this way via NaN
      def.value !== BigInt(0) && payload.value % def.value === BigInt(0)
    ) : floatSafeRemainder(payload.value, def.value) === 0;
    if (isMultiple)
      return;
    payload.issues.push({
      origin: typeof payload.value,
      code: "not_multiple_of",
      divisor: def.value,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
const $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
  $ZodCheck.init(inst, def);
  def.format = def.format || "float64";
  const isInt = def.format?.includes("int");
  const origin = isInt ? "int" : "number";
  const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    bag.format = def.format;
    bag.minimum = minimum;
    bag.maximum = maximum;
    if (isInt)
      bag.pattern = integer;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    if (isInt) {
      if (!Number.isInteger(input)) {
        payload.issues.push({
          expected: origin,
          format: def.format,
          code: "invalid_type",
          continue: false,
          input,
          inst
        });
        return;
      }
      if (!Number.isSafeInteger(input)) {
        if (input > 0) {
          payload.issues.push({
            input,
            code: "too_big",
            maximum: Number.MAX_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        } else {
          payload.issues.push({
            input,
            code: "too_small",
            minimum: Number.MIN_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        }
        return;
      }
    }
    if (input < minimum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_small",
        minimum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
    if (input > maximum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_big",
        maximum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
  };
});
const $ZodCheckMaxLength = /* @__PURE__ */ $constructor("$ZodCheckMaxLength", (inst, def) => {
  var _a2;
  $ZodCheck.init(inst, def);
  (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasLength);
  inst._zod.onattach.push((inst2) => {
    const curr = inst2._zod.bag.maximum ?? Number.POSITIVE_INFINITY;
    if (def.maximum < curr)
      inst2._zod.bag.maximum = def.maximum;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units > def.maximum ? codePointLength(input) : units;
    if (length <= def.maximum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_big",
      maximum: def.maximum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
const $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
  var _a2;
  $ZodCheck.init(inst, def);
  (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasLength);
  inst._zod.onattach.push((inst2) => {
    const curr = inst2._zod.bag.minimum ?? Number.NEGATIVE_INFINITY;
    if (def.minimum > curr)
      inst2._zod.bag.minimum = def.minimum;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.minimum && units < def.minimum * 2 ? codePointLength(input) : units;
    if (length >= def.minimum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_small",
      minimum: def.minimum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
const $ZodCheckLengthEquals = /* @__PURE__ */ $constructor("$ZodCheckLengthEquals", (inst, def) => {
  var _a2;
  $ZodCheck.init(inst, def);
  (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasLength);
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    bag.minimum = def.length;
    bag.maximum = def.length;
    bag.length = def.length;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.length && units <= def.length * 2 ? codePointLength(input) : units;
    if (length === def.length)
      return;
    const origin = getLengthableOrigin(input);
    const tooBig = length > def.length;
    payload.issues.push({
      origin,
      ...tooBig ? { code: "too_big", maximum: def.length } : { code: "too_small", minimum: def.length },
      inclusive: true,
      exact: true,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
const $ZodCheckStringFormat = /* @__PURE__ */ $constructor("$ZodCheckStringFormat", (inst, def) => {
  var _a2, _b;
  $ZodCheck.init(inst, def);
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    bag.format = def.format;
    if (def.pattern) {
      bag.patterns ?? (bag.patterns = /* @__PURE__ */ new Set());
      bag.patterns.add(def.pattern);
    }
  });
  if (def.pattern)
    (_a2 = inst._zod).check ?? (_a2.check = (payload) => {
      def.pattern.lastIndex = 0;
      if (def.pattern.test(payload.value))
        return;
      payload.issues.push({
        origin: "string",
        code: "invalid_format",
        format: def.format,
        input: payload.value,
        ...def.pattern ? { pattern: def.pattern.toString() } : {},
        inst,
        continue: !def.abort
      });
    });
  else
    (_b = inst._zod).check ?? (_b.check = () => {
    });
});
const $ZodCheckRegex = /* @__PURE__ */ $constructor("$ZodCheckRegex", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    def.pattern.lastIndex = 0;
    if (def.pattern.test(payload.value))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "regex",
      input: payload.value,
      pattern: def.pattern.toString(),
      inst,
      continue: !def.abort
    });
  };
});
const $ZodCheckLowerCase = /* @__PURE__ */ $constructor("$ZodCheckLowerCase", (inst, def) => {
  def.pattern ?? (def.pattern = lowercase);
  $ZodCheckStringFormat.init(inst, def);
});
const $ZodCheckUpperCase = /* @__PURE__ */ $constructor("$ZodCheckUpperCase", (inst, def) => {
  def.pattern ?? (def.pattern = uppercase);
  $ZodCheckStringFormat.init(inst, def);
});
const $ZodCheckIncludes = /* @__PURE__ */ $constructor("$ZodCheckIncludes", (inst, def) => {
  $ZodCheck.init(inst, def);
  const escapedRegex = escapeRegex(def.includes);
  const pattern = new RegExp(typeof def.position === "number" ? `^.{${def.position},}${escapedRegex}` : escapedRegex);
  def.pattern = pattern;
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    bag.patterns ?? (bag.patterns = /* @__PURE__ */ new Set());
    bag.patterns.add(pattern);
  });
  inst._zod.check = (payload) => {
    if (payload.value.includes(def.includes, def.position))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "includes",
      includes: def.includes,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
const $ZodCheckStartsWith = /* @__PURE__ */ $constructor("$ZodCheckStartsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`^${escapeRegex(def.prefix)}.*`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    bag.patterns ?? (bag.patterns = /* @__PURE__ */ new Set());
    bag.patterns.add(pattern);
  });
  inst._zod.check = (payload) => {
    if (payload.value.startsWith(def.prefix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "starts_with",
      prefix: def.prefix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
const $ZodCheckEndsWith = /* @__PURE__ */ $constructor("$ZodCheckEndsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`.*${escapeRegex(def.suffix)}$`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    bag.patterns ?? (bag.patterns = /* @__PURE__ */ new Set());
    bag.patterns.add(pattern);
  });
  inst._zod.check = (payload) => {
    if (payload.value.endsWith(def.suffix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "ends_with",
      suffix: def.suffix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
const $ZodCheckOverwrite = /* @__PURE__ */ $constructor("$ZodCheckOverwrite", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    payload.value = def.tx(payload.value);
  };
});
class Doc {
  constructor(args = [], closed = {}) {
    this.content = [];
    this.indent = 0;
    this.args = args;
    this.closed = closed;
  }
  indented(fn) {
    this.indent += 1;
    fn(this);
    this.indent -= 1;
  }
  write(arg) {
    if (typeof arg === "function") {
      arg(this, { execution: "sync" });
      arg(this, { execution: "async" });
      return;
    }
    const content = arg;
    const lines = content.split("\n").filter((x) => x);
    const minIndent = Math.min(...lines.map((x) => x.length - x.trimStart().length));
    const dedented = lines.map((x) => x.slice(minIndent)).map((x) => " ".repeat(this.indent * 2) + x);
    for (const line of dedented) {
      this.content.push(line);
    }
  }
  compile() {
    const F = Function;
    const content = this?.content ?? [``];
    const factory = new F(...Object.keys(this.closed), `return function (${this.args.join(", ")}) {
${content.join("\n")}
};`);
    return factory(...Object.values(this.closed));
  }
}
const version = {
  major: 4,
  minor: 5,
  patch: 4
};
const $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
  var _a2;
  inst ?? (inst = {});
  inst._zod.def = def;
  inst._zod.bag = inst._zod.bag || {};
  inst._zod.version = version;
  const defChecks = inst._zod.def.checks;
  const checks = inst._zod.traits.has("$ZodCheck") ? [inst, ...defChecks ?? []] : defChecks?.length ? [...defChecks] : [];
  for (const ch of checks) {
    for (const fn of ch._zod.onattach) {
      fn(inst);
    }
  }
  if (checks.length === 0) {
    (_a2 = inst._zod).deferred ?? (_a2.deferred = []);
    inst._zod.deferred?.push(() => {
      inst._zod.run = inst._zod.parse;
    });
  } else {
    const runChecks = (payload, checks2, ctx) => {
      if (payload.memo)
        return payload;
      let isAborted = aborted(payload);
      let asyncResult;
      for (const ch of checks2) {
        if (ch._zod.def.when) {
          if (explicitlyAborted(payload))
            continue;
          const shouldRun = ch._zod.def.when(payload);
          if (!shouldRun)
            continue;
        } else if (isAborted) {
          continue;
        }
        const currLen = payload.issues.length;
        const _ = ch._zod.check(payload);
        if (_ instanceof Promise && ctx?.async === false) {
          throw new $ZodAsyncError();
        }
        if (asyncResult || _ instanceof Promise) {
          asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
            await _;
            const nextLen = payload.issues.length;
            if (nextLen === currLen)
              return;
            attachSchema(payload.issues, currLen, inst);
            if (!isAborted)
              isAborted = aborted(payload, currLen);
          });
        } else {
          const nextLen = payload.issues.length;
          if (nextLen === currLen)
            continue;
          attachSchema(payload.issues, currLen, inst);
          if (!isAborted)
            isAborted = aborted(payload, currLen);
        }
      }
      if (asyncResult) {
        return asyncResult.then(() => {
          return payload;
        });
      }
      return payload;
    };
    const handleCanaryResult = (canary, payload, ctx) => {
      if (aborted(canary)) {
        canary.aborted = true;
        return canary;
      }
      const checkResult = runChecks(payload, checks, ctx);
      if (checkResult instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return checkResult.then((checkResult2) => inst._zod.parse(checkResult2, ctx));
      }
      return inst._zod.parse(checkResult, ctx);
    };
    inst._zod.run = (payload, ctx) => {
      if (ctx.skipChecks) {
        return inst._zod.parse(payload, ctx);
      }
      if (ctx.direction === "backward") {
        const canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
        if (canary instanceof Promise) {
          return canary.then((canary2) => {
            return handleCanaryResult(canary2, payload, ctx);
          });
        }
        return handleCanaryResult(canary, payload, ctx);
      }
      const result = inst._zod.parse(payload, ctx);
      if (result instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return result.then((result2) => runChecks(result2, checks, ctx));
      }
      return runChecks(result, checks, ctx);
    };
  }
}, {
  // Wrappers extend this by installing a richer factory over it; reading it eagerly would defeat the laziness.
  get "~standard"() {
    return hide(this, "~standard", standardProps(this));
  },
  set "~standard"(value) {
    own(this, "~standard", value);
  }
});
const toStandardResult = (r) => r.success ? { value: r.data } : { issues: r.error?.issues };
function standardProps(inst) {
  return {
    validate: (value) => {
      try {
        return toStandardResult(safeParse$1(inst, value));
      } catch (_) {
        return safeParseAsync$1(inst, value).then(toStandardResult);
      }
    },
    vendor: "zod",
    version: 1
  };
}
const $ZodString = /* @__PURE__ */ $constructor("$ZodString", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = [...inst?._zod.bag?.patterns ?? []].pop() ?? string$1(inst._zod.bag);
  inst._zod.parse = (payload, _) => {
    if (def.coerce)
      try {
        payload.value = String(payload.value);
      } catch (_2) {
      }
    if (typeof payload.value === "string")
      return payload;
    payload.issues.push({
      expected: "string",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
const $ZodStringFormat = /* @__PURE__ */ $constructor("$ZodStringFormat", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  $ZodString.init(inst, def);
});
const $ZodGUID = /* @__PURE__ */ $constructor("$ZodGUID", (inst, def) => {
  def.pattern ?? (def.pattern = guid);
  $ZodStringFormat.init(inst, def);
});
const $ZodUUID = /* @__PURE__ */ $constructor("$ZodUUID", (inst, def) => {
  if (def.version) {
    const versionMap = {
      v1: 1,
      v2: 2,
      v3: 3,
      v4: 4,
      v5: 5,
      v6: 6,
      v7: 7,
      v8: 8
    };
    const v = versionMap[def.version];
    if (v === void 0)
      throw new Error(`Invalid UUID version: "${def.version}"`);
    def.pattern ?? (def.pattern = uuid$2(v));
  } else
    def.pattern ?? (def.pattern = uuid$2());
  $ZodStringFormat.init(inst, def);
});
const $ZodEmail = /* @__PURE__ */ $constructor("$ZodEmail", (inst, def) => {
  def.pattern ?? (def.pattern = email);
  $ZodStringFormat.init(inst, def);
});
const URL_BAD_FORMAT = 1;
const URL_UNPARSEABLE = 2;
function parseURLObject(trimmed, def) {
  if (!def.normalize && def.protocol?.source === httpProtocol.source && !/^https?:\/\//i.test(trimmed)) {
    return URL_BAD_FORMAT;
  }
  try {
    return new URL(trimmed);
  } catch {
    return URL_UNPARSEABLE;
  }
}
const asciiTabOrNewline = /[\t\n\r]/g;
function stripTabAndNewline(value) {
  return value.replace(asciiTabOrNewline, "");
}
function urlHostnameOk(url, hostname) {
  hostname.lastIndex = 0;
  return hostname.test(url.hostname);
}
function urlProtocolOk(url, protocol) {
  protocol.lastIndex = 0;
  return protocol.test(url.protocol.endsWith(":") ? url.protocol.slice(0, -1) : url.protocol);
}
const $ZodURL = /* @__PURE__ */ $constructor("$ZodURL", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    try {
      const trimmed = payload.value.trim();
      const url = parseURLObject(trimmed, def);
      if (url === URL_BAD_FORMAT) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid URL format",
          input: payload.value,
          inst,
          continue: !def.abort
        });
        return;
      }
      if (url === URL_UNPARSEABLE) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          input: payload.value,
          inst,
          continue: !def.abort
        });
        return;
      }
      if (def.hostname && !urlHostnameOk(url, def.hostname)) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid hostname",
          pattern: def.hostname.source,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      }
      if (def.protocol && !urlProtocolOk(url, def.protocol)) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid protocol",
          pattern: def.protocol.source,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      }
      payload.value = def.normalize ? url.href : stripTabAndNewline(trimmed);
      return;
    } catch (_) {
      payload.issues.push({
        code: "invalid_format",
        format: "url",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
const $ZodEmoji = /* @__PURE__ */ $constructor("$ZodEmoji", (inst, def) => {
  def.pattern ?? (def.pattern = emoji());
  $ZodStringFormat.init(inst, def);
});
const $ZodNanoID = /* @__PURE__ */ $constructor("$ZodNanoID", (inst, def) => {
  if (def.length !== void 0 && (!Number.isInteger(def.length) || def.length < 1))
    throw new Error(`Invalid nanoid length: ${def.length}`);
  def.pattern ?? (def.pattern = def.length === void 0 ? nanoid : nanoidOfLength(def.length));
  $ZodStringFormat.init(inst, def);
});
const $ZodCUID = /* @__PURE__ */ $constructor("$ZodCUID", (inst, def) => {
  def.pattern ?? (def.pattern = cuid);
  $ZodStringFormat.init(inst, def);
});
const $ZodCUID2 = /* @__PURE__ */ $constructor("$ZodCUID2", (inst, def) => {
  def.pattern ?? (def.pattern = cuid2);
  $ZodStringFormat.init(inst, def);
});
const $ZodULID = /* @__PURE__ */ $constructor("$ZodULID", (inst, def) => {
  def.pattern ?? (def.pattern = ulid);
  $ZodStringFormat.init(inst, def);
});
const $ZodXID = /* @__PURE__ */ $constructor("$ZodXID", (inst, def) => {
  def.pattern ?? (def.pattern = xid);
  $ZodStringFormat.init(inst, def);
});
const $ZodKSUID = /* @__PURE__ */ $constructor("$ZodKSUID", (inst, def) => {
  def.pattern ?? (def.pattern = ksuid);
  $ZodStringFormat.init(inst, def);
});
const $ZodISODateTime = /* @__PURE__ */ $constructor("$ZodISODateTime", (inst, def) => {
  def.pattern ?? (def.pattern = datetime$1(def));
  $ZodStringFormat.init(inst, def);
  if (def.local || def.precision === -1) {
    inst._zod.bag.laxFormat = true;
    inst._zod.onattach.push((s) => {
      s._zod.bag.laxFormat = true;
    });
  }
});
const $ZodISODate = /* @__PURE__ */ $constructor("$ZodISODate", (inst, def) => {
  def.pattern ?? (def.pattern = date);
  $ZodStringFormat.init(inst, def);
});
const $ZodISOTime = /* @__PURE__ */ $constructor("$ZodISOTime", (inst, def) => {
  def.pattern ?? (def.pattern = time(def));
  $ZodStringFormat.init(inst, def);
});
const $ZodISODuration = /* @__PURE__ */ $constructor("$ZodISODuration", (inst, def) => {
  def.pattern ?? (def.pattern = duration);
  $ZodStringFormat.init(inst, def);
});
const $ZodIPv4 = /* @__PURE__ */ $constructor("$ZodIPv4", (inst, def) => {
  def.pattern ?? (def.pattern = ipv4);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.format = `ipv4`;
});
const ipv6Alphabet = /^[0-9a-fA-F:.]+$/;
function isValidIPv6(value) {
  if (!ipv6Alphabet.test(value))
    return false;
  try {
    new URL(`http://[${value}]`);
    return true;
  } catch {
    return false;
  }
}
const $ZodIPv6 = /* @__PURE__ */ $constructor("$ZodIPv6", (inst, def) => {
  def.pattern ?? (def.pattern = ipv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.format = `ipv6`;
  inst._zod.check = (payload) => {
    if (!isValidIPv6(payload.value)) {
      payload.issues.push({
        code: "invalid_format",
        format: "ipv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
const $ZodCIDRv4 = /* @__PURE__ */ $constructor("$ZodCIDRv4", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv4);
  $ZodStringFormat.init(inst, def);
});
function isValidCIDRv6(value) {
  const parts = value.split("/");
  if (parts.length !== 2)
    return false;
  const [address, prefix] = parts;
  if (!prefix)
    return false;
  const prefixNum = Number(prefix);
  if (`${prefixNum}` !== prefix)
    return false;
  if (prefixNum < 0 || prefixNum > 128)
    return false;
  return isValidIPv6(address);
}
const $ZodCIDRv6 = /* @__PURE__ */ $constructor("$ZodCIDRv6", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (!isValidCIDRv6(payload.value)) {
      payload.issues.push({
        code: "invalid_format",
        format: "cidrv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
function isValidBase64(data) {
  if (data === "")
    return true;
  if (/\s/.test(data))
    return false;
  if (data.length % 4 !== 0)
    return false;
  try {
    atob(data);
    return true;
  } catch {
    return false;
  }
}
const $ZodBase64 = /* @__PURE__ */ $constructor("$ZodBase64", (inst, def) => {
  def.pattern ?? (def.pattern = base64);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.contentEncoding = "base64";
  inst._zod.check = (payload) => {
    if (isValidBase64(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
function isValidBase64URL(data) {
  if (!base64url.test(data))
    return false;
  const base642 = data.replace(/[-_]/g, (c) => c === "-" ? "+" : "/");
  const padded = base642.padEnd(Math.ceil(base642.length / 4) * 4, "=");
  return isValidBase64(padded);
}
const $ZodBase64URL = /* @__PURE__ */ $constructor("$ZodBase64URL", (inst, def) => {
  def.pattern ?? (def.pattern = base64url);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.contentEncoding = "base64url";
  inst._zod.check = (payload) => {
    if (isValidBase64URL(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64url",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
const $ZodE164 = /* @__PURE__ */ $constructor("$ZodE164", (inst, def) => {
  def.pattern ?? (def.pattern = e164);
  $ZodStringFormat.init(inst, def);
});
function isValidJWT(token, algorithm = null) {
  try {
    const tokensParts = token.split(".");
    if (tokensParts.length !== 3)
      return false;
    const [header] = tokensParts;
    if (!header)
      return false;
    const parsedHeader = JSON.parse(atob(header));
    if ("typ" in parsedHeader && parsedHeader?.typ !== "JWT")
      return false;
    if (!parsedHeader.alg)
      return false;
    if (algorithm && (!("alg" in parsedHeader) || parsedHeader.alg !== algorithm))
      return false;
    return true;
  } catch {
    return false;
  }
}
const $ZodJWT = /* @__PURE__ */ $constructor("$ZodJWT", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidJWT(payload.value, def.alg))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "jwt",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
const $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = inst._zod.bag.pattern ?? number$1;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Number(payload.value);
      } catch (_) {
      }
    const input = payload.value;
    if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
      return payload;
    }
    const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? String(input) : void 0 : void 0;
    payload.issues.push({
      expected: "number",
      code: "invalid_type",
      input,
      inst,
      ...received ? { received } : {}
    });
    return payload;
  };
});
const $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
  $ZodCheckNumberFormat.init(inst, def);
  $ZodNumber.init(inst, def);
});
const $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = boolean$1;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Boolean(payload.value);
      } catch (_) {
      }
    const input = payload.value;
    if (typeof input === "boolean")
      return payload;
    payload.issues.push({
      expected: "boolean",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
const $ZodNull = /* @__PURE__ */ $constructor("$ZodNull", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = _null$2;
  inst._zod.values = /* @__PURE__ */ new Set([null]);
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (input === null)
      return payload;
    payload.issues.push({
      expected: "null",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
const $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload) => payload;
});
const $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _ctx) => {
    payload.issues.push({
      expected: "never",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
function handleArrayResult(result, final, index) {
  if (result.issues.length) {
    final.issues.push(...prefixIssues(index, result.issues));
  }
  final.value[index] = result.value;
}
const $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
  $ZodType.init(inst, def);
  const memo2 = globalConfig.memoizer;
  memo2?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!Array.isArray(input)) {
      payload.issues.push({
        expected: "array",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo2 ? memo2.alloc(inst, payload, Array(input.length), ctx) : Array(input.length);
    const proms = [];
    for (let i = 0; i < input.length; i++) {
      const item = input[i];
      const result = def.element._zod.run({
        value: item,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        proms.push(result.then((result2) => handleArrayResult(result2, payload, i)));
      } else {
        handleArrayResult(result, payload, i);
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
});
function handlePropertyResult(result, final, key, input, optin, optout) {
  const isPresent = key in input;
  const isOptionalOut = optout === "optional";
  if (!isPresent && isOptionalOut && optin === "optional") {
    return;
  }
  if (result.issues.length) {
    if (optin !== void 0 && isOptionalOut && !isPresent) {
      return;
    }
    final.issues.push(...prefixIssues(key, result.issues));
  }
  if (!isPresent && optin === void 0) {
    if (!result.issues.length) {
      final.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: void 0,
        path: [key]
      });
    }
    return;
  }
  if (result.value === void 0) {
    if (isPresent) {
      final.value[key] = void 0;
    }
  } else {
    final.value[key] = result.value;
  }
}
const NO_SYMBOL_KEYS = [];
function normalizeDef(def) {
  const keys = Object.keys(def.shape);
  const ownSymbols = Object.getOwnPropertySymbols(def.shape);
  const symbolKeys = ownSymbols.length ? ownSymbols : NO_SYMBOL_KEYS;
  const allKeys = symbolKeys.length ? [...keys, ...symbolKeys] : keys;
  for (const k of allKeys) {
    if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) {
      throw new Error(`Invalid element at key "${String(k)}": expected a Zod schema`);
    }
  }
  const okeys = optionalKeys(def.shape);
  return {
    ...def,
    allKeys,
    symbolKeys,
    // string-only: handleCatchall matches it against `for...in`, which never yields a symbol
    keySet: new Set(keys),
    numKeys: keys.length,
    optionalKeys: new Set(okeys)
  };
}
function handleCatchall(proms, input, payload, ctx, def, inst) {
  const unrecognized = [];
  const keySet = def.keySet;
  const _catchall = def.catchall._zod;
  const t = _catchall.def.type;
  const optin = _catchall.optin;
  const optout = _catchall.optout;
  for (const key in input) {
    if (keySet.has(key))
      continue;
    if (key === "__proto__") {
      if (t === "never")
        unrecognized.push(key);
      continue;
    }
    if (t === "never") {
      unrecognized.push(key);
      continue;
    }
    const r = _catchall.run({ value: input[key], issues: [] }, ctx);
    if (r instanceof Promise) {
      proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, optin, optout)));
    } else {
      handlePropertyResult(r, payload, key, input, optin, optout);
    }
  }
  if (unrecognized.length) {
    payload.issues.push({
      code: "unrecognized_keys",
      keys: unrecognized,
      input,
      inst,
      // Describes the shape of the input, not the validity of the parsed value, so it never aborts. The parse still fails; the schema's own checks just get to run first, and an enclosing intersection can reconcile the key against a sibling operand.
      continue: true
    });
  }
  if (!proms.length)
    return payload;
  return Promise.all(proms).then(() => {
    return payload;
  });
}
const propShapes = /* @__PURE__ */ new WeakMap();
const $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
  $ZodType.init(inst, def);
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  if (!desc?.get) {
    const sh = def.shape;
    propShapes.set(def, sh);
    Object.defineProperty(def, "shape", {
      get: () => {
        const newSh = { ...sh };
        Object.defineProperty(def, "shape", {
          value: newSh
        });
        propShapes.set(def, newSh);
        return newSh;
      }
    });
  }
  const _normalized = cached(() => normalizeDef(def));
  defineLazyInternal(inst, "propValues", (zod) => {
    const shape = zod.def.shape;
    const propValues = {};
    for (const key in shape) {
      const field = shape[key]._zod;
      if (field.values) {
        if (!Object.prototype.hasOwnProperty.call(propValues, key)) {
          assignProp(propValues, key, /* @__PURE__ */ new Set());
        }
        for (const v of field.values)
          propValues[key].add(v);
        if (field.optin !== void 0)
          propValues[key].add(void 0);
      }
    }
    return propValues;
  });
  const isObject$1 = isObject;
  const catchall = def.catchall;
  let value;
  const memo2 = globalConfig.memoizer;
  memo2?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject$1(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo2 ? memo2.alloc(inst, payload, {}, ctx) : {};
    const proms = [];
    const shape = value.shape;
    for (const key of value.allKeys) {
      if (key === "__proto__")
        continue;
      const el = shape[key];
      const optin = el._zod.optin;
      const optout = el._zod.optout;
      const r = el._zod.run({ value: input[key], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, optin, optout)));
      } else {
        handlePropertyResult(r, payload, key, input, optin, optout);
      }
    }
    if (!catchall) {
      return proms.length ? Promise.all(proms).then(() => payload) : payload;
    }
    return handleCatchall(proms, input, payload, ctx, _normalized.value, inst);
  };
});
const $ZodObjectJIT = /* @__PURE__ */ $constructor("$ZodObjectJIT", (inst, def) => {
  $ZodObject.init(inst, def);
  const superParse = inst._zod.parse;
  const _normalized = cached(() => normalizeDef(def));
  const memo2 = globalConfig.memoizer;
  const generateFastpass = (shape) => {
    const normalized = _normalized.value;
    const syms = normalized.symbolKeys;
    const doc = new Doc(["payload", "ctx"], { shape, inst, memo: memo2, syms });
    const parseStr = (k) => `shape[${k}]._zod.run({ value: input[${k}], issues: [] }, ctx)`;
    const prefixStr = (id, k) => `
          for (let i = 0; i < ${id}.issues.length; i++) {
            const iss = ${id}.issues[i];
            iss.path = iss.path ? [${k}, ...iss.path] : [${k}];
            payload.issues.push(iss);
          }`;
    doc.write(`const input = payload.value;`);
    const ids = /* @__PURE__ */ Object.create(null);
    let counter = 0;
    for (const key of normalized.allKeys) {
      ids[key] = `key_${counter++}`;
    }
    doc.write(memo2 ? `const newResult = memo.alloc(inst, payload, {}, ctx);` : `const newResult = {};`);
    for (const key of normalized.allKeys) {
      if (key === "__proto__")
        continue;
      const id = ids[key];
      const k = typeof key === "symbol" ? `syms[${syms.indexOf(key)}]` : esc(key);
      const isPresent = `${k} in input`;
      const schema = shape[key];
      const optin = schema?._zod?.optin;
      const isOptionalIn = optin !== void 0;
      const isOptionalOut = schema?._zod?.optout === "optional";
      doc.write(`const ${id} = ${parseStr(k)};`);
      if (isOptionalIn && isOptionalOut) {
        const assign = optin === "optional" ? `${id}_present` : `${id}.value !== undefined || ${id}_present`;
        doc.write(`
        const ${id}_present = ${isPresent};
        if (!${id}.issues.length || ${id}_present) {
          if (${id}.issues.length) {${prefixStr(id, k)}
          }

          if (${assign}) {
            newResult[${k}] = ${id}.value;
          }
        }

      `);
      } else if (!isOptionalIn) {
        doc.write(`
        const ${id}_present = ${isPresent};
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
        if (!${id}_present && !${id}.issues.length) {
          payload.issues.push({
            code: "invalid_type",
            expected: "nonoptional",
            input: undefined,
            path: [${k}]
          });
        }

        if (${id}_present) {
          newResult[${k}] = ${id}.value;
        }

      `);
      } else {
        doc.write(`
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
        
        if (${id}.value === undefined) {
          if (${isPresent}) {
            newResult[${k}] = undefined;
          }
        } else {
          newResult[${k}] = ${id}.value;
        }

      `);
      }
    }
    doc.write(`payload.value = newResult;`);
    doc.write(`return payload;`);
    return doc.compile();
  };
  let fastpass;
  const isObject$1 = isObject;
  const jit = !globalConfig.jitless;
  const allowsEval$1 = allowsEval;
  const fastEnabled = jit && allowsEval$1.value;
  const catchall = def.catchall;
  let value;
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject$1(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    if (jit && fastEnabled && ctx?.async === false && ctx.jitless !== true) {
      if (!fastpass)
        fastpass = generateFastpass(def.shape);
      payload = fastpass(payload, ctx);
      if (!catchall)
        return payload;
      return handleCatchall([], input, payload, ctx, value, inst);
    }
    return superParse(payload, ctx);
  };
});
function handleUnionResults(results, final, inst, ctx) {
  for (const result of results) {
    if (result.issues.length === 0) {
      final.value = result.value;
      return final;
    }
  }
  const nonaborted = results.filter((r) => !aborted(r));
  if (nonaborted.length === 1) {
    final.value = nonaborted[0].value;
    return nonaborted[0];
  }
  final.issues.push({
    code: "invalid_union",
    input: final.value,
    inst,
    errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  });
  return final;
}
const $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.options.some((o) => o._zod.optin === "defaulted") ? "defaulted" : zod.def.options.some((o) => o._zod.optin !== void 0) ? "optional" : void 0);
  defineLazyInternal(inst, "optout", (zod) => zod.def.options.some((o) => o._zod.optout === "optional") ? "optional" : void 0);
  defineLazyInternal(inst, "values", (zod) => {
    if (zod.def.options.every((o) => o._zod.values)) {
      return new Set(zod.def.options.flatMap((option) => Array.from(option._zod.values)));
    }
    return void 0;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    if (zod.def.options.every((o) => o._zod.pattern)) {
      const patterns = zod.def.options.map((o) => o._zod.pattern);
      return new RegExp(`^(${patterns.map((p) => cleanRegex(p.source)).join("|")})$`);
    }
    return void 0;
  });
  const first = def.options.length === 1 ? def.options[0]._zod.run : null;
  inst._zod.parse = (payload, ctx) => {
    if (first) {
      return first(payload, ctx);
    }
    let async = false;
    const results = [];
    for (const option of def.options) {
      const result = option._zod.run({
        value: payload.value,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        results.push(result);
        async = true;
      } else {
        if (result.issues.length === 0)
          return result;
        results.push(result);
      }
    }
    if (!async)
      return handleUnionResults(results, payload, inst, ctx);
    return Promise.all(results).then((results2) => {
      return handleUnionResults(results2, payload, inst, ctx);
    });
  };
});
const $ZodDiscriminatedUnion = /* @__PURE__ */ $constructor("$ZodDiscriminatedUnion", (inst, def) => {
  def.inclusive = false;
  $ZodUnion.init(inst, def);
  const _super = inst._zod.parse;
  defineLazyInternal(inst, "propValues", (zod) => {
    const propValues = {};
    for (const option of zod.def.options) {
      const pv = option._zod.propValues;
      if (!pv || Object.keys(pv).length === 0)
        throw new Error(`Invalid discriminated union option at index "${zod.def.options.indexOf(option)}"`);
      for (const [k, v] of Object.entries(pv)) {
        if (!Object.prototype.hasOwnProperty.call(propValues, k)) {
          assignProp(propValues, k, /* @__PURE__ */ new Set());
        }
        for (const val of v) {
          propValues[k].add(val);
        }
      }
    }
    return propValues;
  });
  def.options.forEach((option, i) => {
    const propShape = propShapes.get(option._zod.def);
    if (propShape && !Object.prototype.hasOwnProperty.call(propShape, def.discriminator)) {
      throw new Error(`Invalid discriminated union option at index "${i}"`);
    }
  });
  const disc = cached(() => {
    const opts = def.options;
    const map = /* @__PURE__ */ new Map();
    for (const o of opts) {
      const values = o._zod.propValues?.[def.discriminator];
      if (!values || values.size === 0)
        throw new Error(`Invalid discriminated union option at index "${def.options.indexOf(o)}"`);
      for (const v of values) {
        if (map.has(v)) {
          throw new Error(`Duplicate discriminator value "${String(v)}"`);
        }
        map.set(v, o);
      }
    }
    return map;
  });
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!isObject(input)) {
      payload.issues.push({
        code: "invalid_type",
        expected: "object",
        input,
        inst
      });
      return payload;
    }
    const opt = disc.value.get(input?.[def.discriminator]);
    if (opt) {
      return opt._zod.run(payload, ctx);
    }
    if (def.unionFallback || ctx.direction === "backward") {
      return _super(payload, ctx);
    }
    payload.issues.push({
      code: "invalid_union",
      errors: [],
      note: "No matching discriminator",
      discriminator: def.discriminator,
      options: Array.from(disc.value.keys()),
      input,
      path: [def.discriminator],
      inst
    });
    return payload;
  };
});
const $ZodIntersection = /* @__PURE__ */ $constructor("$ZodIntersection", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    const left = def.left._zod.run({ value: input, issues: [] }, ctx);
    const right = def.right._zod.run({ value: input, issues: [] }, ctx);
    const async = left instanceof Promise || right instanceof Promise;
    if (async) {
      return Promise.all([left, right]).then(([left2, right2]) => {
        return handleIntersectionResults(payload, left2, right2);
      });
    }
    return handleIntersectionResults(payload, left, right);
  };
});
function mergeValues(a, b) {
  if (a === b) {
    return { valid: true, data: a };
  }
  if (a instanceof Date && b instanceof Date && +a === +b) {
    return { valid: true, data: a };
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const bKeys = Object.keys(b);
    const sharedKeys = Object.keys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    if (Object.prototype.hasOwnProperty.call(newObj, "__proto__"))
      delete newObj.__proto__;
    for (const key of sharedKeys) {
      if (key === "__proto__")
        continue;
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [key, ...sharedValue.mergeErrorPath]
        };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return { valid: false, mergeErrorPath: [] };
    }
    const newArray = [];
    for (let index = 0; index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [index, ...sharedValue.mergeErrorPath]
        };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  }
  return { valid: false, mergeErrorPath: [] };
}
function handleIntersectionResults(result, left, right) {
  const unrecKeys = /* @__PURE__ */ new Map();
  let unrecIssue;
  const keyIssues = /* @__PURE__ */ new Map();
  const collect = (iss, side) => {
    let keys;
    if (iss.code === "unrecognized_keys" && !iss.path?.length) {
      unrecIssue ?? (unrecIssue = iss);
      keys = iss.keys;
    } else if (iss.code === "invalid_key" && iss.origin === "record" && iss.path?.length === 1) {
      const k = String(iss.path[0]);
      if (!keyIssues.has(k))
        keyIssues.set(k, iss);
      keys = [k];
    } else {
      return false;
    }
    for (const k of keys) {
      if (!unrecKeys.has(k))
        unrecKeys.set(k, {});
      unrecKeys.get(k)[side] = true;
    }
    return true;
  };
  for (const iss of left.issues) {
    if (!collect(iss, "l"))
      result.issues.push(iss);
  }
  for (const iss of right.issues) {
    if (!collect(iss, "r"))
      result.issues.push(iss);
  }
  const bothKeys = [...unrecKeys].filter(([, f]) => f.l && f.r).map(([k]) => k);
  if (bothKeys.length) {
    const aggregated = unrecIssue ? bothKeys.filter((k) => unrecIssue.keys.includes(k)) : [];
    if (aggregated.length)
      result.issues.push({ ...unrecIssue, keys: aggregated });
    for (const k of bothKeys) {
      if (!aggregated.includes(k) && keyIssues.has(k))
        result.issues.push(keyIssues.get(k));
    }
  }
  const merged = mergeValues(left.value, right.value);
  if (!merged.valid) {
    if (aborted(result))
      return result;
    throw new Error(`Unmergable intersection. Error path: ${JSON.stringify(merged.mergeErrorPath)}`);
  }
  result.value = merged.data;
  return result;
}
const $ZodTuple = /* @__PURE__ */ $constructor("$ZodTuple", (inst, def) => {
  $ZodType.init(inst, def);
  const items = def.items;
  const memo2 = globalConfig.memoizer;
  memo2?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!Array.isArray(input)) {
      payload.issues.push({
        input,
        inst,
        expected: "tuple",
        code: "invalid_type"
      });
      return payload;
    }
    payload.value = memo2 ? memo2.alloc(inst, payload, [], ctx) : [];
    const proms = [];
    const optinStart = getTupleOptStart(items, "optin");
    const optoutStart = getTupleOptStart(items, "optout");
    if (!def.rest) {
      if (input.length < optinStart) {
        payload.issues.push({
          code: "too_small",
          minimum: optinStart,
          inclusive: true,
          input,
          inst,
          origin: "array"
        });
        return payload;
      }
      if (input.length > items.length) {
        payload.issues.push({
          code: "too_big",
          maximum: items.length,
          inclusive: true,
          input,
          inst,
          origin: "array"
        });
      }
    }
    const itemResults = new Array(items.length);
    for (let i = 0; i < items.length; i++) {
      const r = items[i]._zod.run({ value: input[i], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((rr) => {
          itemResults[i] = rr;
        }));
      } else {
        itemResults[i] = r;
      }
    }
    if (def.rest) {
      let i = items.length - 1;
      const rest = input.slice(items.length);
      for (const el of rest) {
        i++;
        const result = def.rest._zod.run({ value: el, issues: [] }, ctx);
        if (result instanceof Promise) {
          proms.push(result.then((r) => handleTupleResult(r, payload, i)));
        } else {
          handleTupleResult(result, payload, i);
        }
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => handleTupleResults(itemResults, payload, items, input, optoutStart));
    }
    return handleTupleResults(itemResults, payload, items, input, optoutStart);
  };
});
function getTupleOptStart(items, key) {
  for (let i = items.length - 1; i >= 0; i--) {
    const omittable = key === "optin" ? items[i]._zod.optin !== void 0 : items[i]._zod.optout === "optional";
    if (!omittable)
      return i + 1;
  }
  return 0;
}
function handleTupleResult(result, final, index) {
  if (result.issues.length) {
    final.issues.push(...prefixIssues(index, result.issues));
  }
  final.value[index] = result.value;
}
function handleTupleResults(itemResults, final, items, input, optoutStart) {
  for (let i = 0; i < items.length; i++) {
    const r = itemResults[i];
    const isPresent = i < input.length;
    if (!isPresent && i >= optoutStart && items[i]._zod.optin === "optional") {
      final.value.length = i;
      break;
    }
    if (r.issues.length) {
      if (!isPresent && i >= optoutStart) {
        final.value.length = i;
        break;
      }
      final.issues.push(...prefixIssues(i, r.issues));
    }
    final.value[i] = r.value;
  }
  for (let i = final.value.length - 1; i >= input.length; i--) {
    if (items[i]._zod.optout === "optional" && final.value[i] === void 0) {
      final.value.length = i;
    } else {
      break;
    }
  }
  return final;
}
const $ZodRecord = /* @__PURE__ */ $constructor("$ZodRecord", (inst, def) => {
  $ZodType.init(inst, def);
  const memo2 = globalConfig.memoizer;
  memo2?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!isPlainObject(input)) {
      payload.issues.push({
        expected: "record",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    const proms = [];
    const values = def.keyType._zod.values;
    if (values && !def.partial) {
      payload.value = memo2 ? memo2.alloc(inst, payload, {}, ctx) : {};
      const recordKeys = /* @__PURE__ */ new Set();
      for (const key of values) {
        if (typeof key === "string" || typeof key === "number" || typeof key === "symbol") {
          recordKeys.add(typeof key === "number" ? key.toString() : key);
          if (key === "__proto__")
            continue;
          const keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
          if (keyResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (keyResult.issues.length) {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key,
              path: [key],
              inst
            });
            continue;
          }
          const outKey = keyResult.value;
          if (outKey === "__proto__")
            continue;
          const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
          if (result instanceof Promise) {
            proms.push(result.then((result2) => {
              if (result2.issues.length) {
                payload.issues.push(...prefixIssues(key, result2.issues));
              }
              payload.value[outKey] = result2.value;
            }));
          } else {
            if (result.issues.length) {
              payload.issues.push(...prefixIssues(key, result.issues));
            }
            payload.value[outKey] = result.value;
          }
        }
      }
      let unrecognized;
      for (const key in input) {
        if (!recordKeys.has(key)) {
          if (def.mode === "loose") {
            if (key === "__proto__")
              continue;
            payload.value[key] = input[key];
          } else {
            unrecognized = unrecognized ?? [];
            unrecognized.push(key);
          }
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized,
          continue: true
        });
      }
    } else {
      payload.value = memo2 ? memo2.alloc(inst, payload, {}, ctx) : {};
      let unrecognized;
      for (const key of Reflect.ownKeys(input)) {
        if (key === "__proto__")
          continue;
        if (!Object.prototype.propertyIsEnumerable.call(input, key))
          continue;
        let keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
        if (keyResult instanceof Promise) {
          throw new Error("Async schemas not supported in object keys currently");
        }
        const checkNumericKey = typeof key === "string" && number$1.test(key) && keyResult.issues.length;
        if (checkNumericKey) {
          const retryResult = def.keyType._zod.run({ value: Number(key), issues: [] }, ctx);
          if (retryResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (retryResult.issues.length === 0) {
            keyResult = retryResult;
          }
        }
        if (keyResult.issues.length) {
          if (def.mode === "loose") {
            payload.value[key] = input[key];
          } else if (values) {
            unrecognized = unrecognized ?? [];
            unrecognized.push(key);
          } else {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key,
              path: [key],
              inst
            });
          }
          continue;
        }
        const outKey = keyResult.value;
        if (outKey === "__proto__")
          continue;
        const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
        if (result instanceof Promise) {
          proms.push(result.then((result2) => {
            if (result2.issues.length) {
              payload.issues.push(...prefixIssues(key, result2.issues));
            }
            payload.value[outKey] = result2.value;
          }));
        } else {
          if (result.issues.length) {
            payload.issues.push(...prefixIssues(key, result.issues));
          }
          payload.value[outKey] = result.value;
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized,
          continue: true
        });
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
});
const $ZodEnum = /* @__PURE__ */ $constructor("$ZodEnum", (inst, def) => {
  $ZodType.init(inst, def);
  const values = getEnumValues(def.entries);
  const valuesSet = new Set(values);
  inst._zod.values = valuesSet;
  const patternValues = values.filter((k) => propertyKeyTypes.has(typeof k));
  inst._zod.pattern = new RegExp(patternValues.length ? `^(${patternValues.map((o) => escapeRegex(o.toString())).join("|")})$` : "^[^\\s\\S]$");
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (valuesSet.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values,
      input,
      inst
    });
    return payload;
  };
});
const $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
  $ZodType.init(inst, def);
  const values = new Set(def.values);
  inst._zod.values = values;
  inst._zod.pattern = new RegExp(def.values.length ? `^(${def.values.map((o) => typeof o === "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$` : "^[^\\s\\S]$");
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (values.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values: def.values,
      input,
      inst
    });
    return payload;
  };
});
const $ZodTransform = /* @__PURE__ */ $constructor("$ZodTransform", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  globalConfig.memoizer?.guard(inst);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    const _out = def.transform(payload.value, payload);
    if (ctx.async) {
      const output = _out instanceof Promise ? _out : Promise.resolve(_out);
      return output.then((output2) => {
        payload.value = output2;
        return payload;
      });
    }
    if (_out instanceof Promise) {
      throw new $ZodAsyncError();
    }
    payload.value = _out;
    return payload;
  };
});
function handleOptionalResult(payload, result) {
  payload.value = result.issues.length ? void 0 : result.value;
  return payload;
}
const $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  inst._zod.optout = "optional";
  defineLazyInternal(inst, "values", (zod) => {
    const values = zod.def.innerType._zod.values;
    return values ? /* @__PURE__ */ new Set([...values, void 0]) : void 0;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === void 0) {
      if (def.innerType._zod.optin !== "defaulted")
        return payload;
      const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
      if (result instanceof Promise)
        return result.then((result2) => handleOptionalResult(payload, result2));
      return handleOptionalResult(payload, result);
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
const $ZodExactOptional = /* @__PURE__ */ $constructor("$ZodExactOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  defineLazyInternal(inst, "pattern", (zod) => zod.def.innerType._zod.pattern);
  inst._zod.parse = (payload, ctx) => {
    return def.innerType._zod.run(payload, ctx);
  };
});
const $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : void 0;
  });
  defineLazyInternal(inst, "values", (zod) => {
    return zod.def.innerType._zod.values ? /* @__PURE__ */ new Set([...zod.def.innerType._zod.values, null]) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === null)
      return payload;
    return def.innerType._zod.run(payload, ctx);
  };
});
const $ZodDefault = /* @__PURE__ */ $constructor("$ZodDefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "defaulted";
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === void 0) {
      payload.value = def.defaultValue;
      return payload;
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result2) => handleDefaultResult(result2, def));
    }
    return handleDefaultResult(result, def);
  };
});
function handleDefaultResult(payload, def) {
  if (payload.value === void 0) {
    payload.value = def.defaultValue;
  }
  return payload;
}
const $ZodPrefault = /* @__PURE__ */ $constructor("$ZodPrefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "defaulted";
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === void 0) {
      payload.value = def.defaultValue;
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
const $ZodNonOptional = /* @__PURE__ */ $constructor("$ZodNonOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => {
    const v = zod.def.innerType._zod.values;
    return v ? new Set([...v].filter((x) => x !== void 0)) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result2) => handleNonOptionalResult(result2, inst));
    }
    return handleNonOptionalResult(result, inst);
  };
});
function handleNonOptionalResult(payload, inst) {
  if (!payload.issues.length && payload.value === void 0) {
    payload.issues.push({
      code: "invalid_type",
      expected: "nonoptional",
      input: payload.value,
      inst
    });
  }
  return payload;
}
function handleCatchResult(payload, result, def, ctx) {
  if (!result.issues.length) {
    payload.value = result.value;
    if (result.memo)
      payload.memo = true;
    return payload;
  }
  payload.value = def.catchValue({
    ...result,
    value: payload.value,
    error: {
      issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config()))
    },
    input: payload.value
  });
  return payload;
}
const $ZodCatch = /* @__PURE__ */ $constructor("$ZodCatch", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
    if (result instanceof Promise) {
      return result.then((result2) => handleCatchResult(payload, result2, def, ctx));
    }
    return handleCatchResult(payload, result, def, ctx);
  };
});
const $ZodPipe = /* @__PURE__ */ $constructor("$ZodPipe", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => zod.def.in._zod.values);
  defineLazyInternal(inst, "optin", (zod) => zod.def.in._zod.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.out._zod.optout);
  defineLazyInternal(inst, "propValues", (zod) => zod.def.in._zod.propValues);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      const right = def.out._zod.run(payload, ctx);
      if (right instanceof Promise) {
        return right.then((right2) => handlePipeResult(right2, def.in, ctx));
      }
      return handlePipeResult(right, def.in, ctx);
    }
    const left = def.in._zod.run(payload, ctx);
    if (left instanceof Promise) {
      return left.then((left2) => handlePipeResult(left2, def.out, ctx));
    }
    return handlePipeResult(left, def.out, ctx);
  };
});
function handlePipeResult(left, next, ctx) {
  if (left.issues.some((iss) => iss.code !== "unrecognized_keys")) {
    left.aborted = true;
    return left;
  }
  return next._zod.run({ value: left.value, issues: left.issues }, ctx);
}
const $ZodReadonly = /* @__PURE__ */ $constructor("$ZodReadonly", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "propValues", (zod) => zod.def.innerType._zod.propValues);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType?._zod?.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType?._zod?.optout);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then(handleReadonlyResult);
    }
    return handleReadonlyResult(result);
  };
});
function handleReadonlyResult(payload) {
  if (!payload.memo)
    payload.value = Object.freeze(payload.value);
  return payload;
}
const $ZodCustom = /* @__PURE__ */ $constructor("$ZodCustom", (inst, def) => {
  $ZodCheck.init(inst, def);
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _) => {
    return payload;
  };
  inst._zod.check = (payload) => {
    const input = payload.value;
    const r = def.fn(input);
    if (r instanceof Promise) {
      return r.then((r2) => handleRefineResult(r2, payload, input, inst));
    }
    handleRefineResult(r, payload, input, inst);
    return;
  };
});
function handleRefineResult(result, payload, input, inst) {
  if (!result) {
    const _iss = {
      code: "custom",
      input,
      inst,
      // incorporates params.error into issue reporting
      path: [...inst._zod.def.path ?? []],
      // incorporates params.error into issue reporting
      continue: !inst._zod.def.abort
      // params: inst._zod.def.params,
    };
    if (inst._zod.def.params)
      _iss.params = inst._zod.def.params;
    payload.issues.push(issue(_iss));
  }
}
class $ZodCyclicError extends Error {
  constructor() {
    super(`Cannot parse a reference cycle that closes through a transform`);
    this.name = "ZodCyclicError";
  }
}
const STATE = "~memo";
const NO_ISSUES = [];
function cloneIssues(issues) {
  return issues.map((iss) => iss.path ? { ...iss, path: iss.path.slice() } : { ...iss });
}
const recursive = /* @__PURE__ */ new WeakMap();
function isRecursive(inst, stack) {
  const cached2 = recursive.get(inst);
  if (cached2 !== void 0)
    return cached2;
  if (stack.has(inst))
    return true;
  stack.add(inst);
  let result = false;
  const check = (child) => {
    if (!result && child?._zod && isRecursive(child, stack))
      result = true;
  };
  const def = inst._zod.def;
  const kind = def.type;
  switch (kind) {
    case "object": {
      for (const key of Reflect.ownKeys(def.shape))
        check(def.shape[key]);
      check(def.catchall);
      break;
    }
    case "array":
      check(def.element);
      break;
    case "tuple":
      for (const el of def.items)
        check(el);
      check(def.rest);
      break;
    case "record":
    case "map":
      check(def.keyType);
      check(def.valueType);
      break;
    case "set":
      check(def.valueType);
      break;
    case "union":
      for (const el of def.options)
        check(el);
      break;
    case "intersection":
      check(def.left);
      check(def.right);
      break;
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "catch":
    case "readonly":
    case "nonoptional":
    case "promise":
    case "success":
      check(def.innerType);
      break;
    case "pipe":
      check(def.in);
      check(def.out);
      break;
    case "function":
      check(def.input);
      check(def.output);
      break;
    // reading `_zod.innerType` resolves the getter once and caches it
    case "lazy":
      check(inst._zod.innerType);
      break;
    // a leaf by choice: `parts` are regex fragments, not data positions
    case "template_literal":
    // leaves
    case "string":
    case "number":
    case "int":
    case "boolean":
    case "bigint":
    case "symbol":
    case "undefined":
    case "null":
    case "void":
    case "never":
    case "any":
    case "unknown":
    case "date":
    case "nan":
    case "enum":
    case "literal":
    case "file":
    case "transform":
    case "custom":
      break;
    default: {
      for (const key in def) {
        const desc = Object.getOwnPropertyDescriptor(def, key);
        if (!desc || desc.get)
          continue;
        const value = desc.value;
        if (!value || typeof value !== "object")
          continue;
        if (value._zod)
          check(value);
        else if (Array.isArray(value))
          for (const el of value)
            check(el);
      }
    }
  }
  stack.delete(inst);
  recursive.set(inst, result);
  return result;
}
function bucketFor(state, inst) {
  let bucket = state.buckets.get(inst);
  if (!bucket) {
    bucket = /* @__PURE__ */ new Map();
    state.buckets.set(inst, bucket);
  }
  return bucket;
}
let handoff;
const open = [];
const memo = {
  alloc(_inst, payload, empty) {
    const bucket = handoff;
    if (!bucket)
      return empty;
    handoff = void 0;
    const entry = { value: empty, issues: null };
    bucket.set(payload.value, entry);
    open.push(entry);
    return empty;
  },
  guard(inst) {
    var _a2;
    (_a2 = inst._zod).deferred ?? (_a2.deferred = []);
    inst._zod.deferred.push(() => {
      const base2 = inst._zod.parse;
      const wrapped = (payload, ctx) => {
        if (ctx.direction !== "backward" && isBackEdge(ctx, payload.value))
          throw new $ZodCyclicError();
        return base2(payload, ctx);
      };
      inst._zod.parse = wrapped;
      if (inst._zod.run === base2)
        inst._zod.run = wrapped;
    });
  },
  attach(inst) {
    var _a2;
    let isRecursiveInst;
    let lastCtx;
    let lastBucket;
    (_a2 = inst._zod).deferred ?? (_a2.deferred = []);
    inst._zod.deferred.push(() => {
      const base2 = inst._zod.parse;
      const wrapped = (payload, ctx) => {
        if (isRecursiveInst === void 0) {
          isRecursiveInst = isRecursive(inst, /* @__PURE__ */ new Set());
          if (!isRecursiveInst) {
            inst._zod.parse = base2;
            if (inst._zod.run === wrapped)
              inst._zod.run = base2;
            return base2(payload, ctx);
          }
        }
        const input = payload.value;
        if (input === null || typeof input !== "object")
          return base2(payload, ctx);
        let state = ctx[STATE];
        if (!state) {
          state = { buckets: /* @__PURE__ */ new Map(), backEdges: void 0 };
          ctx[STATE] = state;
        }
        let bucket;
        if (lastCtx === ctx) {
          bucket = lastBucket;
        } else {
          bucket = bucketFor(state, inst);
          lastCtx = ctx;
          lastBucket = bucket;
        }
        const hit = bucket.get(input);
        if (hit) {
          payload.value = hit.value;
          if (hit.issues) {
            if (hit.issues.length)
              payload.issues.push(...cloneIssues(hit.issues));
          } else {
            payload.memo = true;
            state.backEdges ?? (state.backEdges = /* @__PURE__ */ new Set());
            state.backEdges.add(hit.value);
          }
          return payload;
        }
        handoff = bucket;
        const depth = open.length;
        const result = base2(payload, ctx);
        handoff = void 0;
        const entry = open.length > depth ? open.pop() : void 0;
        if (result instanceof Promise) {
          return result.then((r) => {
            if (entry)
              entry.issues = r.issues.length ? cloneIssues(r.issues) : NO_ISSUES;
            return r;
          });
        }
        if (entry)
          entry.issues = result.issues.length ? cloneIssues(result.issues) : NO_ISSUES;
        return result;
      };
      inst._zod.parse = wrapped;
      if (inst._zod.run === base2)
        inst._zod.run = wrapped;
    });
  }
};
function memoizer() {
  return memo;
}
function isBackEdge(ctx, value) {
  const backEdges = ctx[STATE]?.backEdges;
  return backEdges !== void 0 && value !== null && typeof value === "object" && backEdges.has(value);
}
const error = () => {
  const Sizable = {
    string: { unit: "characters", verb: "to have" },
    file: { unit: "bytes", verb: "to have" },
    array: { unit: "items", verb: "to have" },
    set: { unit: "items", verb: "to have" },
    map: { unit: "entries", verb: "to have" }
  };
  function getSizing(origin) {
    return Sizable[origin] ?? null;
  }
  const FormatDictionary = {
    regex: "input",
    email: "email address",
    url: "URL",
    emoji: "emoji",
    uuid: "UUID",
    uuidv4: "UUIDv4",
    uuidv6: "UUIDv6",
    nanoid: "nanoid",
    guid: "GUID",
    cuid: "cuid",
    cuid2: "cuid2",
    ulid: "ULID",
    xid: "XID",
    ksuid: "KSUID",
    datetime: "ISO datetime",
    date: "ISO date",
    time: "ISO time",
    duration: "ISO duration",
    ipv4: "IPv4 address",
    ipv6: "IPv6 address",
    mac: "MAC address",
    cidrv4: "IPv4 range",
    cidrv6: "IPv6 range",
    base64: "base64-encoded string",
    base64url: "base64url-encoded string",
    json_string: "JSON string",
    e164: "E.164 number",
    credit_card: "credit card number",
    jwt: "JWT",
    template_literal: "input"
  };
  const TypeDictionary = {
    // Compatibility: "nan" -> "NaN" for display
    nan: "NaN"
    // All other type names omitted - they fall back to raw values via ?? operator
  };
  function getTypeName(type, input) {
    if (type === "number" && typeof input === "number" && !Number.isFinite(input)) {
      return String(input);
    }
    return TypeDictionary[type] ?? type;
  }
  return (issue2) => {
    switch (issue2.code) {
      case "invalid_type": {
        const expected = getTypeName(issue2.expected);
        const receivedType = parsedType(issue2.input);
        const received = getTypeName(receivedType, issue2.input);
        return `Invalid input: expected ${expected}, received ${received}`;
      }
      case "invalid_value":
        if (issue2.values.length === 1)
          return `Invalid input: expected ${stringifyPrimitive(issue2.values[0])}`;
        return `Invalid option: expected one of ${joinValues(issue2.values, "|")}`;
      case "too_big": {
        const adj = issue2.exact ? "exactly " : issue2.inclusive ? "<=" : "<";
        const sizing = getSizing(issue2.origin);
        if (sizing)
          return `Too big: expected ${issue2.origin ?? "value"} to have ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elements"}`;
        return `Too big: expected ${issue2.origin ?? "value"} to be ${adj}${issue2.maximum.toString()}`;
      }
      case "too_small": {
        const adj = issue2.exact ? "exactly " : issue2.inclusive ? ">=" : ">";
        const sizing = getSizing(issue2.origin);
        if (sizing) {
          return `Too small: expected ${issue2.origin} to have ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
        }
        return `Too small: expected ${issue2.origin} to be ${adj}${issue2.minimum.toString()}`;
      }
      case "invalid_format": {
        const _issue = issue2;
        if (_issue.format === "starts_with") {
          return `Invalid string: must start with "${_issue.prefix}"`;
        }
        if (_issue.format === "ends_with")
          return `Invalid string: must end with "${_issue.suffix}"`;
        if (_issue.format === "includes")
          return `Invalid string: must include "${_issue.includes}"`;
        if (_issue.format === "regex")
          return `Invalid string: must match pattern ${_issue.pattern}`;
        return `Invalid ${FormatDictionary[_issue.format] ?? issue2.format}`;
      }
      case "not_multiple_of":
        return `Invalid number: must be a multiple of ${issue2.divisor}`;
      case "unrecognized_keys":
        return `Unrecognized key${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
      case "invalid_key":
        return `Invalid key in ${issue2.origin}`;
      case "invalid_union":
        if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
          const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
          return `Invalid discriminator value. Expected ${opts}`;
        }
        if (issue2.inclusive === false) {
          return "Invalid input: more than one option matched";
        }
        return "Invalid input";
      case "invalid_element":
        return `Invalid value in ${issue2.origin}`;
      default:
        return `Invalid input`;
    }
  };
};
function en() {
  return {
    localeError: error()
  };
}
var _a;
class $ZodRegistry {
  constructor() {
    this._map = /* @__PURE__ */ new WeakMap();
    this._idmap = /* @__PURE__ */ new Map();
  }
  add(schema, ..._meta) {
    const meta = _meta[0];
    this._map.set(schema, meta);
    if (meta && typeof meta === "object" && "id" in meta) {
      this._idmap.set(meta.id, schema);
    }
    return this;
  }
  clear() {
    this._map = /* @__PURE__ */ new WeakMap();
    this._idmap = /* @__PURE__ */ new Map();
    return this;
  }
  remove(schema) {
    const meta = this._map.get(schema);
    if (meta && typeof meta === "object" && "id" in meta) {
      this._idmap.delete(meta.id);
    }
    this._map.delete(schema);
    return this;
  }
  get(schema) {
    const p = schema._zod.parent;
    if (p) {
      const pm = { ...this.get(p) ?? {} };
      delete pm.id;
      const f = { ...pm, ...this._map.get(schema) };
      return Object.keys(f).length ? f : void 0;
    }
    return this._map.get(schema);
  }
  has(schema) {
    return this._map.has(schema);
  }
}
function registry() {
  return new $ZodRegistry();
}
(_a = globalThis).__zod_globalRegistry ?? (_a.__zod_globalRegistry = registry());
const globalRegistry = globalThis.__zod_globalRegistry;
// @__NO_SIDE_EFFECTS__
function _string(Class, params) {
  return new Class({
    type: "string",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _email(Class, params) {
  return new Class({
    type: "string",
    format: "email",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _guid(Class, params) {
  return new Class({
    type: "string",
    format: "guid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuid(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv4(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v4",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv6(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v6",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv7(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v7",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _url(Class, params) {
  return new Class({
    type: "string",
    format: "url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _emoji(Class, params) {
  return new Class({
    type: "string",
    format: "emoji",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _nanoid(Class, params) {
  return new Class({
    type: "string",
    format: "nanoid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cuid(Class, params) {
  return new Class({
    type: "string",
    format: "cuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cuid2(Class, params) {
  return new Class({
    type: "string",
    format: "cuid2",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ulid(Class, params) {
  return new Class({
    type: "string",
    format: "ulid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _xid(Class, params) {
  return new Class({
    type: "string",
    format: "xid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ksuid(Class, params) {
  return new Class({
    type: "string",
    format: "ksuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ipv4(Class, params) {
  return new Class({
    type: "string",
    format: "ipv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ipv6(Class, params) {
  return new Class({
    type: "string",
    format: "ipv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cidrv4(Class, params) {
  return new Class({
    type: "string",
    format: "cidrv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cidrv6(Class, params) {
  return new Class({
    type: "string",
    format: "cidrv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _base64(Class, params) {
  return new Class({
    type: "string",
    format: "base64",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _base64url(Class, params) {
  return new Class({
    type: "string",
    format: "base64url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _e164(Class, params) {
  return new Class({
    type: "string",
    format: "e164",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _jwt(Class, params) {
  return new Class({
    type: "string",
    format: "jwt",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDateTime(Class, params) {
  return new Class({
    type: "string",
    format: "datetime",
    check: "string_format",
    offset: false,
    local: false,
    precision: null,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDate(Class, params) {
  return new Class({
    type: "string",
    format: "date",
    check: "string_format",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoTime(Class, params) {
  return new Class({
    type: "string",
    format: "time",
    check: "string_format",
    precision: null,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDuration(Class, params) {
  return new Class({
    type: "string",
    format: "duration",
    check: "string_format",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _number(Class, params) {
  return new Class({
    type: "number",
    checks: [],
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _int(Class, params) {
  return new Class({
    type: "number",
    check: "number_format",
    abort: false,
    format: "safeint",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _boolean(Class, params) {
  return new Class({
    type: "boolean",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _null$1(Class, params) {
  return new Class({
    type: "null",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _unknown(Class) {
  return new Class({
    type: "unknown"
  });
}
// @__NO_SIDE_EFFECTS__
function _never(Class, params) {
  return new Class({
    type: "never",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _lt(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
// @__NO_SIDE_EFFECTS__
function _lte(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
// @__NO_SIDE_EFFECTS__
function _gt(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
// @__NO_SIDE_EFFECTS__
function _gte(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
// @__NO_SIDE_EFFECTS__
function _multipleOf(value, params) {
  return new $ZodCheckMultipleOf({
    check: "multiple_of",
    ...normalizeParams(params),
    value
  });
}
// @__NO_SIDE_EFFECTS__
function _maxLength(maximum, params) {
  const ch = new $ZodCheckMaxLength({
    check: "max_length",
    ...normalizeParams(params),
    maximum
  });
  return ch;
}
// @__NO_SIDE_EFFECTS__
function _minLength(minimum, params) {
  return new $ZodCheckMinLength({
    check: "min_length",
    ...normalizeParams(params),
    minimum
  });
}
// @__NO_SIDE_EFFECTS__
function _length(length, params) {
  return new $ZodCheckLengthEquals({
    check: "length_equals",
    ...normalizeParams(params),
    length
  });
}
// @__NO_SIDE_EFFECTS__
function _regex(pattern, params) {
  return new $ZodCheckRegex({
    check: "string_format",
    format: "regex",
    ...normalizeParams(params),
    pattern
  });
}
// @__NO_SIDE_EFFECTS__
function _lowercase(params) {
  return new $ZodCheckLowerCase({
    check: "string_format",
    format: "lowercase",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uppercase(params) {
  return new $ZodCheckUpperCase({
    check: "string_format",
    format: "uppercase",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _includes(includes, params) {
  return new $ZodCheckIncludes({
    check: "string_format",
    format: "includes",
    ...normalizeParams(params),
    includes
  });
}
// @__NO_SIDE_EFFECTS__
function _startsWith(prefix, params) {
  return new $ZodCheckStartsWith({
    check: "string_format",
    format: "starts_with",
    ...normalizeParams(params),
    prefix
  });
}
// @__NO_SIDE_EFFECTS__
function _endsWith(suffix, params) {
  return new $ZodCheckEndsWith({
    check: "string_format",
    format: "ends_with",
    ...normalizeParams(params),
    suffix
  });
}
// @__NO_SIDE_EFFECTS__
function _overwrite(tx) {
  return new $ZodCheckOverwrite({
    check: "overwrite",
    tx
  });
}
// @__NO_SIDE_EFFECTS__
function _normalize(form) {
  return /* @__PURE__ */ _overwrite((input) => input.normalize(form));
}
// @__NO_SIDE_EFFECTS__
function _trim() {
  return /* @__PURE__ */ _overwrite((input) => input.trim());
}
// @__NO_SIDE_EFFECTS__
function _toLowerCase() {
  return /* @__PURE__ */ _overwrite((input) => input.toLowerCase());
}
// @__NO_SIDE_EFFECTS__
function _toUpperCase() {
  return /* @__PURE__ */ _overwrite((input) => input.toUpperCase());
}
// @__NO_SIDE_EFFECTS__
function _slugify() {
  return /* @__PURE__ */ _overwrite((input) => slugify(input));
}
// @__NO_SIDE_EFFECTS__
function _array(Class, element, params) {
  return new Class({
    type: "array",
    element,
    // get element() {
    //   return element;
    // },
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _refine(Class, fn, _params) {
  const schema = new Class({
    type: "custom",
    check: "custom",
    fn,
    ...normalizeParams(_params)
  });
  return schema;
}
// @__NO_SIDE_EFFECTS__
function _superRefine(fn, params) {
  const ch = /* @__PURE__ */ _check((payload) => {
    payload.addIssue = (issue$1) => {
      if (typeof issue$1 === "string") {
        payload.issues.push(issue(issue$1, payload.value, ch._zod.def));
      } else {
        const _issue = issue$1;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        if (!("input" in _issue))
          _issue.input = payload.value;
        _issue.inst ?? (_issue.inst = ch);
        _issue.continue ?? (_issue.continue = !ch._zod.def.abort);
        payload.issues.push(issue(_issue));
      }
    };
    return fn(payload.value, payload);
  }, params);
  return ch;
}
// @__NO_SIDE_EFFECTS__
function _check(fn, params) {
  const ch = new $ZodCheck({
    check: "custom",
    ...normalizeParams(params)
  });
  ch._zod.check = fn;
  return ch;
}
function assignProps(target, ...sources) {
  for (const source of sources) {
    for (const key of Reflect.ownKeys(source)) {
      if (Object.prototype.propertyIsEnumerable.call(source, key)) {
        assignProp(target, key, source[key]);
      }
    }
  }
  return target;
}
function initializeContext(params) {
  let target = params?.target ?? "draft-2020-12";
  if (target === "draft-4")
    target = "draft-04";
  if (target === "draft-7")
    target = "draft-07";
  return {
    processors: params.processors ?? {},
    metadataRegistry: params?.metadata ?? globalRegistry,
    target,
    unrepresentable: params?.unrepresentable ?? "throw",
    override: params?.override ?? (() => {
    }),
    io: params?.io ?? "output",
    counter: 0,
    seen: /* @__PURE__ */ new Map(),
    sharedDefsExtractedFor: void 0,
    sharedEmitDoneFor: void 0,
    cycles: params?.cycles ?? "ref",
    reused: params?.reused ?? "inline",
    intersections: [],
    deferred: [],
    external: params?.external ?? void 0
  };
}
function handleUnrepresentable(schema, ctx, json, params, message) {
  const result = typeof ctx.unrepresentable === "function" ? ctx.unrepresentable({ zodSchema: schema, path: params.path, message }) : ctx.unrepresentable;
  if (result === "any")
    return false;
  if (result === void 0 || result === "throw")
    throw new Error(message);
  Object.assign(json, result);
  return true;
}
function process$1(schema, ctx, _params = { path: [], schemaPath: [] }) {
  var _a2;
  const def = schema._zod.def;
  const seen = ctx.seen.get(schema);
  if (seen) {
    seen.count++;
    const isCycle = _params.schemaPath.includes(schema);
    if (isCycle) {
      seen.cycle = _params.path;
    }
    return seen.schema;
  }
  const result = { schema: {}, count: 1, cycle: void 0, path: _params.path };
  ctx.seen.set(schema, result);
  ctx.sharedDefsExtractedFor = void 0;
  ctx.sharedEmitDoneFor = void 0;
  const overrideSchema = schema._zod.toJSONSchema?.();
  if (overrideSchema) {
    result.schema = overrideSchema;
  } else {
    const params = {
      ..._params,
      schemaPath: [..._params.schemaPath, schema],
      path: _params.path
    };
    if (schema._zod.processJSONSchema) {
      schema._zod.processJSONSchema(ctx, result.schema, params);
    } else {
      const _json = result.schema;
      const processor = ctx.processors[def.type];
      if (!processor) {
        throw new Error(`[toJSONSchema]: Non-representable type encountered: ${def.type}`);
      }
      processor(schema, ctx, _json, params);
    }
    const parent = schema._zod.parent;
    if (parent) {
      if (!result.ref)
        result.ref = parent;
      process$1(parent, ctx, params);
      ctx.seen.get(parent).isParent = true;
    }
  }
  const meta = ctx.metadataRegistry.get(schema);
  if (meta)
    assignProps(result.schema, meta);
  if (ctx.io === "input" && isTransforming(schema)) {
    delete result.schema.examples;
    delete result.schema.default;
  }
  if (ctx.io === "input" && "_prefault" in result.schema)
    (_a2 = result.schema).default ?? (_a2.default = result.schema._prefault);
  delete result.schema._prefault;
  const _result = ctx.seen.get(schema);
  return _result.schema;
}
function encodeJSONPointerSegment(segment) {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}
function extractDefs(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  if (ctx.external && ctx.sharedDefsExtractedFor === ctx.external)
    return;
  const idToSchema = /* @__PURE__ */ new Map();
  for (const entry of ctx.seen.entries()) {
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      const existing = idToSchema.get(id);
      if (existing && existing !== entry[0]) {
        throw new Error(`Duplicate schema id "${id}" detected during JSON Schema conversion. Two different schemas cannot share the same id when converted together.`);
      }
      idToSchema.set(id, entry[0]);
    }
  }
  const makeURI = (entry) => {
    const defsSegment = ctx.target === "draft-2020-12" ? "$defs" : "definitions";
    if (ctx.external) {
      const externalId = ctx.external.registry.get(entry[0])?.id;
      const uriGenerator = ctx.external.uri ?? ((id2) => id2);
      if (externalId) {
        return { ref: uriGenerator(externalId) };
      }
      const id = entry[1].defId ?? entry[1].schema.id ?? `schema${ctx.counter++}`;
      entry[1].defId = id;
      return { defId: id, ref: `${uriGenerator("__shared")}#/${defsSegment}/${encodeJSONPointerSegment(id)}` };
    }
    const uriPrefix = `#`;
    const defUriPrefix = `${uriPrefix}/${defsSegment}/`;
    if (entry[1] === root && !entry[1].schema.id) {
      return { ref: uriPrefix };
    }
    const defId = entry[1].schema.id ?? `__schema${ctx.counter++}`;
    return { defId, ref: defUriPrefix + encodeJSONPointerSegment(defId) };
  };
  const extractToDef = (entry) => {
    if (entry[1].schema.$ref) {
      return;
    }
    const seen = entry[1];
    const { ref, defId } = makeURI(entry);
    seen.def = { ...seen.schema };
    if (defId)
      seen.defId = defId;
    const schema2 = seen.schema;
    for (const key in schema2) {
      delete schema2[key];
    }
    schema2.$ref = ref;
  };
  if (ctx.cycles === "throw") {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.cycle) {
        throw new Error(`Cycle detected: #/${seen.cycle?.join("/")}/<root>

Set the \`cycles\` parameter to \`"ref"\` to resolve cyclical schemas with defs.`);
      }
    }
  }
  for (const entry of ctx.seen.entries()) {
    const seen = entry[1];
    if (schema === entry[0]) {
      extractToDef(entry);
      continue;
    }
    if (ctx.external) {
      const ext = ctx.external.registry.get(entry[0])?.id;
      if (schema !== entry[0] && ext) {
        extractToDef(entry);
        continue;
      }
    }
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      extractToDef(entry);
      continue;
    }
    if (seen.cycle) {
      extractToDef(entry);
      continue;
    }
    if (seen.count > 1) {
      if (ctx.reused === "ref") {
        extractToDef(entry);
        continue;
      }
    }
  }
  if (ctx.external)
    ctx.sharedDefsExtractedFor = ctx.external;
}
function compactTypeUnion(schema) {
  const options = schema.anyOf;
  if (!Array.isArray(options) || options.length === 0 || schema.type !== void 0)
    return;
  const types = [];
  for (const option of options) {
    if (!option || typeof option !== "object")
      return;
    compactTypeUnion(option);
    const keys = Object.keys(option);
    if (keys.length !== 1 || keys[0] !== "type")
      return;
    const type = option.type;
    for (const member of Array.isArray(type) ? type : [type]) {
      if (typeof member !== "string")
        return;
      if (!types.includes(member))
        types.push(member);
    }
  }
  delete schema.anyOf;
  schema.type = types.length === 1 ? types[0] : types;
}
const FOLDABLE_KEYS = /* @__PURE__ */ new Set(["type", "properties", "required", "additionalProperties"]);
const UNION_KEYS = ["oneOf", "anyOf"];
function undeclaredConstraint(member) {
  const extra = member.additionalProperties;
  if (extra === void 0 || extra === false || typeof extra !== "object" || extra === null)
    return null;
  return Object.keys(extra).length ? extra : null;
}
function foldObjects(members2) {
  const objects = [];
  for (const member of members2) {
    if (typeof member !== "object" || member.type !== "object")
      return null;
    for (const key in member) {
      if (!FOLDABLE_KEYS.has(key))
        return null;
    }
    objects.push(member);
  }
  const properties = {};
  const required2 = /* @__PURE__ */ new Set();
  for (const object2 of objects) {
    for (const key in object2.properties) {
      if (Object.prototype.hasOwnProperty.call(properties, key))
        continue;
      const parts = [];
      for (const other of objects) {
        const part = other.properties?.[key] ?? undeclaredConstraint(other);
        if (part === null || part === void 0)
          continue;
        if (!parts.some((seen) => JSON.stringify(seen) === JSON.stringify(part)))
          parts.push(part);
      }
      const merged = parts.length === 1 ? parts[0] : foldObjects(parts) ?? { allOf: parts };
      assignProp(properties, key, merged);
    }
    for (const key of object2.required ?? [])
      required2.add(key);
  }
  const folded = { type: "object", properties };
  if (required2.size)
    folded.required = [...required2];
  if (objects.every((object2) => object2.additionalProperties === false)) {
    folded.additionalProperties = false;
  } else {
    const constraints = [];
    for (const object2 of objects) {
      const constraint = undeclaredConstraint(object2);
      if (constraint && !constraints.some((seen) => JSON.stringify(seen) === JSON.stringify(constraint)))
        constraints.push(constraint);
    }
    if (constraints.length === 1)
      folded.additionalProperties = constraints[0];
    else if (constraints.length > 1)
      folded.additionalProperties = { allOf: constraints };
  }
  return folded;
}
function foldIntersection(json) {
  const allOf = json.allOf;
  if (!Array.isArray(allOf) || allOf.length < 2)
    return;
  for (const key of FOLDABLE_KEYS)
    if (key in json)
      return;
  const unions = allOf.filter((m) => UNION_KEYS.some((k) => Array.isArray(m[k])));
  let folded = null;
  if (!unions.length) {
    folded = foldObjects(allOf);
  } else {
    const union2 = unions[0];
    const keyword = UNION_KEYS.find((k) => Array.isArray(union2[k]));
    if (Object.keys(union2).length !== 1)
      return;
    const rest = allOf.filter((m) => m !== union2);
    const branches = union2[keyword].map((branch) => foldObjects([...rest, branch]));
    if (branches.some((b) => !b))
      return;
    folded = { [keyword]: branches };
  }
  if (!folded)
    return;
  delete json.allOf;
  assignProps(json, folded);
}
function finalize(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  const flattenRef = (zodSchema) => {
    const seen = ctx.seen.get(zodSchema);
    if (seen.ref === null)
      return;
    const schema2 = seen.def ?? seen.schema;
    const _cached = { ...schema2 };
    const ref = seen.ref;
    seen.ref = null;
    if (ref) {
      flattenRef(ref);
      const refSeen = ctx.seen.get(ref);
      const refSchema = refSeen.schema;
      if (refSchema.$ref && (ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0")) {
        schema2.allOf = schema2.allOf ?? [];
        schema2.allOf.push(refSchema);
      } else {
        assignProps(schema2, refSchema);
      }
      assignProps(schema2, _cached);
      const isParentRef = zodSchema._zod.parent === ref;
      if (isParentRef) {
        for (const key in schema2) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (!(key in _cached)) {
            delete schema2[key];
          }
        }
      }
      if (refSchema.$ref && refSeen.def) {
        for (const key in schema2) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (key in refSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(refSeen.def[key])) {
            delete schema2[key];
          }
        }
      }
    }
    const parent = zodSchema._zod.parent;
    if (parent && parent !== ref) {
      flattenRef(parent);
      const parentSeen = ctx.seen.get(parent);
      if (parentSeen?.schema.$ref) {
        schema2.$ref = parentSeen.schema.$ref;
        if (parentSeen.def) {
          for (const key in schema2) {
            if (key === "$ref" || key === "allOf")
              continue;
            if (key in parentSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(parentSeen.def[key])) {
              delete schema2[key];
            }
          }
        }
      }
    }
    ctx.override({
      zodSchema,
      jsonSchema: schema2,
      path: seen.path ?? []
    });
  };
  if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
    for (const entry of [...ctx.seen.entries()].reverse()) {
      flattenRef(entry[0]);
    }
    if (ctx.target !== "openapi-3.0") {
      for (const entry of ctx.seen.entries()) {
        compactTypeUnion(entry[1].def ?? entry[1].schema);
      }
    }
    for (const rewrite of ctx.deferred)
      rewrite();
    if (ctx.intersections.length) {
      const carriers = /* @__PURE__ */ new Map();
      for (const seen of ctx.seen.values()) {
        for (const json of [seen.schema, seen.def]) {
          const allOf = json?.allOf;
          if (!Array.isArray(allOf))
            continue;
          const existing = carriers.get(allOf);
          if (existing)
            existing.push(json);
          else
            carriers.set(allOf, [json]);
        }
      }
      for (const allOf of ctx.intersections) {
        for (const json of carriers.get(allOf) ?? [])
          foldIntersection(json);
      }
    }
  }
  const result = {};
  if (ctx.target === "draft-2020-12") {
    result.$schema = "https://json-schema.org/draft/2020-12/schema";
  } else if (ctx.target === "draft-07") {
    result.$schema = "http://json-schema.org/draft-07/schema#";
  } else if (ctx.target === "draft-04") {
    result.$schema = "http://json-schema.org/draft-04/schema#";
  } else if (ctx.target === "openapi-3.0") ;
  else ;
  if (ctx.external?.uri) {
    const id = ctx.external.registry.get(schema)?.id;
    if (!id)
      throw new Error("Schema is missing an `id` property");
    result.$id = ctx.external.uri(id);
  }
  assignProps(result, root.defId ? root.schema : root.def ?? root.schema);
  const rootMetaId = ctx.metadataRegistry.get(schema)?.id;
  if (rootMetaId !== void 0 && result.id === rootMetaId)
    delete result.id;
  const defs = ctx.external?.defs ?? {};
  if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.def && seen.defId) {
        if (seen.def.id === seen.defId)
          delete seen.def.id;
        assignProp(defs, seen.defId, seen.def);
      }
    }
  }
  if (ctx.external)
    ctx.sharedEmitDoneFor = ctx.external;
  if (ctx.external) ;
  else {
    if (Object.keys(defs).length > 0) {
      if (ctx.target === "draft-2020-12") {
        result.$defs = defs;
      } else {
        result.definitions = defs;
      }
    }
  }
  try {
    const finalized = JSON.parse(JSON.stringify(result));
    Object.defineProperty(finalized, "~standard", {
      value: {
        ...schema["~standard"],
        jsonSchema: {
          input: createStandardJSONSchemaMethod(schema, "input", ctx.processors),
          output: createStandardJSONSchemaMethod(schema, "output", ctx.processors)
        }
      },
      enumerable: false,
      writable: false
    });
    return finalized;
  } catch (_err) {
    throw new Error("Error converting schema to JSON.");
  }
}
function isTransforming(_schema, _ctx) {
  const ctx = _ctx ?? { seen: /* @__PURE__ */ new Set() };
  if (ctx.seen.has(_schema))
    return false;
  ctx.seen.add(_schema);
  const def = _schema._zod.def;
  if (def.type === "transform")
    return true;
  if (def.type === "array")
    return isTransforming(def.element, ctx);
  if (def.type === "set")
    return isTransforming(def.valueType, ctx);
  if (def.type === "lazy")
    return isTransforming(def.getter(), ctx);
  if (def.type === "promise" || def.type === "optional" || def.type === "nonoptional" || def.type === "nullable" || def.type === "readonly" || def.type === "default" || def.type === "prefault" || def.type === "catch") {
    return isTransforming(def.innerType, ctx);
  }
  if (def.type === "intersection") {
    return isTransforming(def.left, ctx) || isTransforming(def.right, ctx);
  }
  if (def.type === "record" || def.type === "map") {
    return isTransforming(def.keyType, ctx) || isTransforming(def.valueType, ctx);
  }
  if (def.type === "pipe") {
    if (_schema._zod.traits.has("$ZodCodec"))
      return true;
    return isTransforming(def.in, ctx) || isTransforming(def.out, ctx);
  }
  if (def.type === "object") {
    for (const key in def.shape) {
      if (isTransforming(def.shape[key], ctx))
        return true;
    }
    return false;
  }
  if (def.type === "union") {
    for (const option of def.options) {
      if (isTransforming(option, ctx))
        return true;
    }
    return false;
  }
  if (def.type === "tuple") {
    for (const item of def.items) {
      if (isTransforming(item, ctx))
        return true;
    }
    if (def.rest && isTransforming(def.rest, ctx))
      return true;
    return false;
  }
  return false;
}
const createToJSONSchemaMethod = (schema, processors = {}) => (params) => {
  const ctx = initializeContext({ ...params, processors });
  process$1(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};
const createStandardJSONSchemaMethod = (schema, io, processors = {}) => (params) => {
  const { libraryOptions, target } = params ?? {};
  const ctx = initializeContext({ ...libraryOptions ?? {}, target, io, processors });
  process$1(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};
const formatMap = {
  guid: "uuid",
  url: "uri",
  datetime: "date-time",
  json_string: "json-string",
  regex: ""
  // do not set
};
const stringProcessor = (schema, ctx, _json, _params) => {
  const json = _json;
  json.type = "string";
  const { minimum, maximum, format, patterns, contentEncoding, laxFormat } = schema._zod.bag;
  if (typeof minimum === "number")
    json.minLength = minimum;
  if (typeof maximum === "number")
    json.maxLength = maximum;
  if (format) {
    json.format = formatMap[format] ?? format;
    if (json.format === "")
      delete json.format;
    if (format === "time" || laxFormat) {
      delete json.format;
    }
  }
  if (contentEncoding)
    json.contentEncoding = contentEncoding;
  if (patterns && patterns.size > 0) {
    const patternList = [...patterns];
    if (patternList.length === 1)
      json.pattern = patternList[0].source;
    else if (patternList.length > 1) {
      json.allOf = [
        ...patternList.map((regex) => ({
          ...ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0" ? { type: "string" } : {},
          pattern: regex.source
        }))
      ];
    }
  }
};
const numberProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const { minimum, maximum, format, multipleOf, exclusiveMaximum, exclusiveMinimum } = schema._zod.bag;
  if (typeof format === "string" && format.includes("int"))
    json.type = "integer";
  else
    json.type = "number";
  const exMin = typeof exclusiveMinimum === "number" && exclusiveMinimum >= (minimum ?? Number.NEGATIVE_INFINITY);
  const exMax = typeof exclusiveMaximum === "number" && exclusiveMaximum <= (maximum ?? Number.POSITIVE_INFINITY);
  const legacy = ctx.target === "draft-04" || ctx.target === "openapi-3.0";
  if (exMin) {
    if (legacy) {
      json.minimum = exclusiveMinimum;
      json.exclusiveMinimum = true;
    } else {
      json.exclusiveMinimum = exclusiveMinimum;
    }
  } else if (typeof minimum === "number") {
    json.minimum = minimum;
  }
  if (exMax) {
    if (legacy) {
      json.maximum = exclusiveMaximum;
      json.exclusiveMaximum = true;
    } else {
      json.exclusiveMaximum = exclusiveMaximum;
    }
  } else if (typeof maximum === "number") {
    json.maximum = maximum;
  }
  if (typeof multipleOf === "number") {
    if (Number.isFinite(multipleOf) && multipleOf !== 0)
      json.multipleOf = Math.abs(multipleOf);
    else
      handleUnrepresentable(schema, ctx, json, params, `A multipleOf divisor of ${multipleOf} cannot be represented in JSON Schema`);
  }
};
const booleanProcessor = (_schema, _ctx, json, _params) => {
  json.type = "boolean";
};
const nullProcessor = (_schema, ctx, json, _params) => {
  if (ctx.target === "openapi-3.0") {
    json.type = "string";
    json.nullable = true;
    json.enum = [null];
  } else {
    json.type = "null";
  }
};
const neverProcessor = (_schema, _ctx, json, _params) => {
  json.not = {};
};
const unknownProcessor = (_schema, _ctx, _json, _params) => {
};
const enumProcessor = (schema, _ctx, json, _params) => {
  const def = schema._zod.def;
  const values = getEnumValues(def.entries);
  if (values.length === 0) {
    json.not = {};
    return;
  }
  if (values.every((v) => typeof v === "number"))
    json.type = "number";
  if (values.every((v) => typeof v === "string"))
    json.type = "string";
  json.enum = values;
};
const literalProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  if (def.values.length === 0) {
    json.not = {};
    return;
  }
  const vals = [];
  for (const val of def.values) {
    if (val === void 0) {
      if (handleUnrepresentable(schema, ctx, json, params, "Literal `undefined` cannot be represented in JSON Schema"))
        return;
    } else if (typeof val === "bigint") {
      if (handleUnrepresentable(schema, ctx, json, params, "BigInt literals cannot be represented in JSON Schema"))
        return;
      vals.push(Number(val));
    } else {
      vals.push(val);
    }
  }
  if (vals.length === 0) ;
  else if (vals.length === 1) {
    const val = vals[0];
    json.type = val === null ? "null" : typeof val;
    if (ctx.target === "draft-04" || ctx.target === "openapi-3.0") {
      json.enum = [val];
    } else {
      json.const = val;
    }
  } else {
    if (vals.every((v) => typeof v === "number"))
      json.type = "number";
    if (vals.every((v) => typeof v === "string"))
      json.type = "string";
    if (vals.every((v) => typeof v === "boolean"))
      json.type = "boolean";
    if (vals.every((v) => v === null))
      json.type = "null";
    json.enum = vals;
  }
};
const customProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Custom types cannot be represented in JSON Schema");
};
const transformProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Transforms cannot be represented in JSON Schema");
};
const arrayProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  const { minimum, maximum } = schema._zod.bag;
  if (typeof minimum === "number")
    json.minItems = minimum;
  if (typeof maximum === "number")
    json.maxItems = maximum;
  json.type = "array";
  json.items = process$1(def.element, ctx, {
    ...params,
    path: [...params.path, "items"]
  });
};
function inputOptin(schema) {
  const def = schema._zod.def;
  if (def.type === "pipe" && def.in._zod.traits.has("$ZodTransform")) {
    return inputOptin(def.out);
  }
  if (def.type === "catch") {
    return inputOptin(def.innerType);
  }
  return schema._zod.optin;
}
const objectProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  const shape = def.shape;
  const symbolKeys = Object.getOwnPropertySymbols(shape);
  if (symbolKeys.length && handleUnrepresentable(schema, ctx, json, params, "Symbol keys cannot be represented in JSON Schema")) {
    return;
  }
  json.type = "object";
  json.properties = {};
  for (const key in shape) {
    assignProp(json.properties, key, process$1(shape[key], ctx, {
      ...params,
      path: [...params.path, "properties", key]
    }));
  }
  const allKeys = new Set(Object.keys(shape));
  const requiredKeys = new Set([...allKeys].filter((key) => {
    const field = def.shape[key];
    if (ctx.io === "input") {
      return inputOptin(field) === void 0;
    } else {
      return field._zod.optout === void 0;
    }
  }));
  if (requiredKeys.size > 0) {
    json.required = Array.from(requiredKeys);
  }
  if (def.catchall?._zod.def.type === "never") {
    json.additionalProperties = false;
  } else if (!def.catchall) {
    if (ctx.io === "output")
      json.additionalProperties = false;
  } else if (def.catchall) {
    json.additionalProperties = process$1(def.catchall, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
};
const unionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const isExclusive = def.inclusive === false;
  const options = def.options.map((x, i) => process$1(x, ctx, {
    ...params,
    path: [...params.path, isExclusive ? "oneOf" : "anyOf", i]
  }));
  if (isExclusive) {
    json.oneOf = options;
  } else {
    json.anyOf = options;
  }
};
const intersectionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const a = process$1(def.left, ctx, {
    ...params,
    path: [...params.path, "allOf", 0]
  });
  const b = process$1(def.right, ctx, {
    ...params,
    path: [...params.path, "allOf", 1]
  });
  const isSimpleIntersection = (val) => "allOf" in val && Object.keys(val).length === 1;
  const allOf = [
    ...isSimpleIntersection(a) ? a.allOf : [a],
    ...isSimpleIntersection(b) ? b.allOf : [b]
  ];
  json.allOf = allOf;
  ctx.intersections.push(allOf);
};
const tupleProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  json.type = "array";
  const prefixPath = ctx.target === "draft-2020-12" ? "prefixItems" : "items";
  const restPath = ctx.target === "draft-2020-12" ? "items" : ctx.target === "openapi-3.0" ? "items" : "additionalItems";
  const prefixItems = def.items.map((x, i) => process$1(x, ctx, {
    ...params,
    path: [...params.path, prefixPath, i]
  }));
  const rest = def.rest ? process$1(def.rest, ctx, {
    ...params,
    path: [...params.path, restPath, ...ctx.target === "openapi-3.0" ? [def.items.length] : []]
  }) : null;
  let minItems = def.items.length;
  while (minItems > 0) {
    const item = def.items[minItems - 1];
    const optional2 = ctx.io === "input" ? inputOptin(item) !== void 0 : item._zod.optout === "optional";
    if (!optional2)
      break;
    minItems--;
  }
  const maxItems = def.items.length;
  const isClosed = !def.rest;
  if (ctx.target === "draft-2020-12") {
    json.prefixItems = prefixItems;
    if (isClosed) {
      json.items = false;
    } else if (rest) {
      json.items = rest;
    }
    if (minItems > 0)
      json.minItems = minItems;
    if (isClosed)
      json.maxItems = maxItems;
  } else if (ctx.target === "openapi-3.0") {
    json.items = {
      anyOf: prefixItems
    };
    if (rest) {
      json.items.anyOf.push(rest);
    }
    if (minItems > 0)
      json.minItems = minItems;
    if (isClosed)
      json.maxItems = maxItems;
  } else {
    json.items = prefixItems;
    if (isClosed) {
      json.additionalItems = false;
    } else if (rest) {
      json.additionalItems = rest;
    }
    if (minItems > 0)
      json.minItems = minItems;
    if (isClosed)
      json.maxItems = maxItems;
  }
  const { minimum, maximum } = schema._zod.bag;
  if (typeof minimum === "number")
    json.minItems = minimum;
  if (typeof maximum === "number")
    json.maxItems = maximum;
};
function stringifyKeyNames(bySchema, json, visited) {
  if (json.$ref) {
    if (visited.has(json))
      return json;
    visited.add(json);
    const def = bySchema.get(json)?.def;
    if (!def)
      return json;
    const inlined = stringifyKeyNames(bySchema, def, visited);
    return inlined === def ? json : inlined;
  }
  for (const keyword of ["anyOf", "oneOf"]) {
    const branches = json[keyword];
    if (!Array.isArray(branches))
      continue;
    const mapped = branches.map((branch) => stringifyKeyNames(bySchema, branch, visited));
    if (mapped.some((branch, i) => branch !== branches[i]))
      json = { ...json, [keyword]: mapped };
  }
  const types = Array.isArray(json.type) ? json.type : [json.type];
  const numericType = !types.includes("string") && types.some((t) => t === "number" || t === "integer");
  const values = json.enum ?? (json.const !== void 0 ? [json.const] : void 0);
  if (!numericType && !values?.some((v) => typeof v === "number"))
    return json;
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf, format, id, ...rest } = json;
  if (rest.enum)
    rest.enum = rest.enum.map((v) => typeof v === "number" ? String(v) : v);
  else if (typeof rest.const === "number")
    rest.const = String(rest.const);
  if (!numericType)
    return rest;
  rest.type = "string";
  if (!values)
    rest.pattern = (types.includes("number") ? number$1 : integer).source;
  return rest;
}
const pendingRecords = /* @__PURE__ */ new WeakMap();
function rewriteKeyNames(ctx) {
  const bySchema = /* @__PURE__ */ new Map();
  for (const entry of ctx.seen.values()) {
    if (entry.def && !bySchema.has(entry.schema))
      bySchema.set(entry.schema, entry);
  }
  const rewrites = /* @__PURE__ */ new Map();
  for (const record2 of pendingRecords.get(ctx) ?? []) {
    const seen = ctx.seen.get(record2);
    const names = (seen?.def ?? seen?.schema)?.propertyNames;
    if (!names || names === true || rewrites.has(names))
      continue;
    const rewritten = stringifyKeyNames(bySchema, names, /* @__PURE__ */ new Set());
    if (rewritten !== names)
      rewrites.set(names, rewritten);
  }
  if (!rewrites.size)
    return;
  for (const entry of ctx.seen.values()) {
    for (const carrier of [entry.schema, entry.def]) {
      const rewritten = carrier && rewrites.get(carrier.propertyNames);
      if (rewritten)
        carrier.propertyNames = rewritten;
    }
  }
}
const recordProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  json.type = "object";
  const keyType = def.keyType;
  const keyBag = keyType._zod.bag;
  const patterns = keyBag?.patterns;
  if (def.mode === "loose" && patterns && patterns.size > 0) {
    const valueSchema = process$1(def.valueType, ctx, {
      ...params,
      path: [...params.path, "patternProperties", "*"]
    });
    json.patternProperties = {};
    for (const pattern of patterns) {
      assignProp(json.patternProperties, pattern.source, valueSchema);
    }
  } else {
    if (ctx.target === "draft-07" || ctx.target === "draft-2020-12") {
      json.propertyNames = process$1(def.keyType, ctx, {
        ...params,
        path: [...params.path, "propertyNames"]
      });
      let pending = pendingRecords.get(ctx);
      if (!pending) {
        pending = [];
        pendingRecords.set(ctx, pending);
        ctx.deferred.push(() => rewriteKeyNames(ctx));
      }
      pending.push(schema);
    }
    json.additionalProperties = process$1(def.valueType, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
  const keyValues = keyType._zod.values;
  const omittableOnInput = ctx.io === "input" && inputOptin(def.valueType) !== void 0;
  if (keyValues && !def.partial && !omittableOnInput) {
    const validKeyValues = [...keyValues].filter((v) => typeof v === "string" || typeof v === "number");
    if (validKeyValues.length > 0) {
      json.required = validKeyValues.map(String);
    }
  }
};
const nullableProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const inner = process$1(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  if (ctx.target === "openapi-3.0") {
    seen.ref = def.innerType;
    json.nullable = true;
  } else {
    json.anyOf = [inner, { type: "null" }];
  }
};
const nonoptionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  process$1(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
const UNREPRESENTABLE_DEFAULT = Symbol();
function serializeDefaultValue(value, schema, ctx, json, params) {
  let unrepresentable = false;
  const serialized = JSON.stringify(value, (_, val) => {
    if (typeof val !== "bigint")
      return val;
    unrepresentable = true;
    return null;
  });
  if (!unrepresentable)
    return JSON.parse(serialized);
  handleUnrepresentable(schema, ctx, json, params, "BigInt defaults cannot be represented in JSON Schema");
  return UNREPRESENTABLE_DEFAULT;
}
const defaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process$1(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  const value = serializeDefaultValue(def.defaultValue, schema, ctx, json, params);
  if (value !== UNREPRESENTABLE_DEFAULT)
    json.default = value;
};
const prefaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process$1(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  if (ctx.io !== "input")
    return;
  const value = serializeDefaultValue(def.defaultValue, schema, ctx, json, params);
  if (value !== UNREPRESENTABLE_DEFAULT)
    json._prefault = value;
};
const catchProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process$1(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  let catchValue;
  try {
    catchValue = def.catchValue(void 0);
  } catch {
    handleUnrepresentable(schema, ctx, json, params, "Dynamic catch values are not supported in JSON Schema");
    return;
  }
  json.default = catchValue;
};
const pipeProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  const inIsTransform = def.in._zod.traits.has("$ZodTransform");
  const innerType = ctx.io === "input" ? inIsTransform ? def.out : def.in : def.out;
  process$1(innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = innerType;
};
const readonlyProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process$1(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  json.readOnly = true;
};
const optionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  process$1(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
const _installedErrorProtos = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
function _lazyMethod(proto, key, make) {
  Object.defineProperty(proto, key, {
    configurable: true,
    enumerable: false,
    get() {
      const value = make(this);
      Object.defineProperty(this, key, { value, configurable: true, writable: true });
      return value;
    },
    set(value) {
      Object.defineProperty(this, key, { value, configurable: true, writable: true });
    }
  });
}
const initializer = (inst, issues) => {
  $ZodError.init(inst, issues);
  inst.name = "ZodError";
  const proto = Object.getPrototypeOf(inst);
  if (_installedErrorProtos.has(proto))
    return;
  _installedErrorProtos.add(proto);
  _lazyMethod(proto, "format", (self) => (mapper) => formatError(self, mapper));
  _lazyMethod(proto, "flatten", (self) => (mapper) => flattenError(self, mapper));
  _lazyMethod(proto, "addIssue", (self) => (issue2) => {
    self.issues.push(issue2);
    self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
  });
  _lazyMethod(proto, "addIssues", (self) => (issues2) => {
    self.issues.push(...issues2);
    self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
  });
  Object.defineProperty(proto, "isEmpty", {
    configurable: true,
    enumerable: false,
    get() {
      return this.issues.length === 0;
    }
  });
};
const ZodRealError = /* @__PURE__ */ $constructor("ZodError", initializer, void 0, {
  Parent: Error
});
const parse = /* @__PURE__ */ _parse(ZodRealError);
const parseAsync = /* @__PURE__ */ _parseAsync(ZodRealError);
const safeParse = /* @__PURE__ */ _safeParse(ZodRealError);
const safeParseAsync = /* @__PURE__ */ _safeParseAsync(ZodRealError);
const encode = /* @__PURE__ */ _encode(ZodRealError);
const decode = /* @__PURE__ */ _decode(ZodRealError);
const encodeAsync = /* @__PURE__ */ _encodeAsync(ZodRealError);
const decodeAsync = /* @__PURE__ */ _decodeAsync(ZodRealError);
const safeEncode = /* @__PURE__ */ _safeEncode(ZodRealError);
const safeDecode = /* @__PURE__ */ _safeDecode(ZodRealError);
const safeEncodeAsync = /* @__PURE__ */ _safeEncodeAsync(ZodRealError);
const safeDecodeAsync = /* @__PURE__ */ _safeDecodeAsync(ZodRealError);
function _ensureDefaultLocale() {
  if (!globalConfig.localeError)
    config(en());
}
function _ensureDefaultMemoizer() {
  if (!globalConfig.memoizer)
    config({ memoizer: memoizer() });
}
const ZodType = /* @__PURE__ */ $constructor("ZodType", (inst, def) => {
  _ensureDefaultLocale();
  $ZodType.init(inst, def);
  inst.def = def;
  inst.type = def.type;
  return inst;
}, {
  check(...chks) {
    const def = this.def;
    return this.clone(mergeDefs(def, {
      checks: [
        ...def.checks ?? [],
        ...chks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
      ]
    }), { parent: true });
  },
  with(...chks) {
    return this.check(...chks);
  },
  clone(def, params) {
    return clone(this, def, params);
  },
  brand() {
    return this;
  },
  register(reg, meta) {
    reg.add(this, meta);
    return this;
  },
  refine(check, params) {
    return this.check(refine(check, params));
  },
  superRefine(refinement, params) {
    return this.check(superRefine(refinement, params));
  },
  overwrite(fn) {
    return this.check(/* @__PURE__ */ _overwrite(fn));
  },
  optional() {
    return optional(this);
  },
  exactOptional() {
    return exactOptional(this);
  },
  nullable() {
    return nullable(this);
  },
  nullish() {
    return optional(nullable(this));
  },
  nonoptional(params) {
    return nonoptional(this, params);
  },
  array() {
    return array(this);
  },
  or(arg) {
    return union([this, arg]);
  },
  and(arg) {
    return intersection(this, arg);
  },
  transform(tx) {
    return pipe(this, transform(tx));
  },
  default(d) {
    return _default(this, d);
  },
  prefault(d) {
    return prefault(this, d);
  },
  catch(params) {
    return _catch(this, params);
  },
  pipe(target) {
    return pipe(this, target);
  },
  readonly() {
    return readonly(this);
  },
  describe(description) {
    const cl = this.clone();
    globalRegistry.add(cl, { description });
    return cl;
  },
  meta(...args) {
    if (args.length === 0)
      return globalRegistry.get(this);
    const cl = this.clone();
    globalRegistry.add(cl, args[0]);
    return cl;
  },
  isOptional() {
    return this.safeParse(void 0).success;
  },
  isNullable() {
    return this.safeParse(null).success;
  },
  apply(fn, ...args) {
    return args.length === 0 ? fn(this) : fn(this, ...args);
  },
  // Overrides core's `~standard` to add `jsonSchema`. Must stay a prototype entry: redefining it per instance demotes instances to dictionary mode.
  get "~standard"() {
    return hide(this, "~standard", {
      ...standardProps(this),
      jsonSchema: {
        input: createStandardJSONSchemaMethod(this, "input"),
        output: createStandardJSONSchemaMethod(this, "output")
      }
    });
  },
  set "~standard"(value) {
    own(this, "~standard", value);
  },
  parse: function _parse2(data, params) {
    return parse(this, data, params, { callee: _parse2 });
  },
  parseAsync: async function _parseAsync2(data, params) {
    return await parseAsync(this, data, params, { callee: _parseAsync2 });
  },
  safeParse(data, params) {
    return safeParse(this, data, params);
  },
  async safeParseAsync(data, params) {
    return safeParseAsync(this, data, params);
  },
  // `spa` is an alias: same function object as `safeParseAsync`, as before.
  get spa() {
    return this?.safeParseAsync;
  },
  set spa(value) {
    own(this, "spa", value);
  },
  encode: function _encode2(data, params) {
    return encode(this, data, params, { callee: _encode2 });
  },
  decode: function _decode2(data, params) {
    return decode(this, data, params, { callee: _decode2 });
  },
  encodeAsync: async function _encodeAsync2(data, params) {
    return await encodeAsync(this, data, params, { callee: _encodeAsync2 });
  },
  decodeAsync: async function _decodeAsync2(data, params) {
    return await decodeAsync(this, data, params, { callee: _decodeAsync2 });
  },
  safeEncode(data, params) {
    return safeEncode(this, data, params);
  },
  safeDecode(data, params) {
    return safeDecode(this, data, params);
  },
  async safeEncodeAsync(data, params) {
    return safeEncodeAsync(this, data, params);
  },
  async safeDecodeAsync(data, params) {
    return safeDecodeAsync(this, data, params);
  },
  toJSONSchema(params) {
    return createToJSONSchemaMethod(this, {})(params);
  },
  // Reads through to the registry on every access, so it must not cache.
  get description() {
    return globalRegistry.get(this)?.description;
  },
  // No setter: `schema._def = x` throws, as it did when `_def` was a non-writable own property.
  get _def() {
    return this._zod.def;
  }
});
const _ZodString = /* @__PURE__ */ $constructor("_ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => stringProcessor(inst, ctx, json);
  const bag = inst._zod.bag;
  inst.format = bag.format ?? null;
  inst.minLength = bag.minimum ?? null;
  inst.maxLength = bag.maximum ?? null;
}, {
  regex(...args) {
    return this.check(/* @__PURE__ */ _regex(...args));
  },
  includes(...args) {
    return this.check(/* @__PURE__ */ _includes(...args));
  },
  startsWith(...args) {
    return this.check(/* @__PURE__ */ _startsWith(...args));
  },
  endsWith(...args) {
    return this.check(/* @__PURE__ */ _endsWith(...args));
  },
  min(...args) {
    return this.check(/* @__PURE__ */ _minLength(...args));
  },
  max(...args) {
    return this.check(/* @__PURE__ */ _maxLength(...args));
  },
  length(...args) {
    return this.check(/* @__PURE__ */ _length(...args));
  },
  nonempty(...args) {
    return this.check(/* @__PURE__ */ _minLength(1, ...args));
  },
  lowercase(params) {
    return this.check(/* @__PURE__ */ _lowercase(params));
  },
  uppercase(params) {
    return this.check(/* @__PURE__ */ _uppercase(params));
  },
  trim() {
    return this.check(/* @__PURE__ */ _trim());
  },
  normalize(...args) {
    return this.check(/* @__PURE__ */ _normalize(...args));
  },
  toLowerCase() {
    return this.check(/* @__PURE__ */ _toLowerCase());
  },
  toUpperCase() {
    return this.check(/* @__PURE__ */ _toUpperCase());
  },
  slugify() {
    return this.check(/* @__PURE__ */ _slugify());
  }
});
const ZodString = /* @__PURE__ */ $constructor("ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  _ZodString.init(inst, def);
}, {
  email(params) {
    return this.check(/* @__PURE__ */ _email(ZodEmail, params));
  },
  url(params) {
    return this.check(/* @__PURE__ */ _url(ZodURL, params));
  },
  jwt(params) {
    return this.check(/* @__PURE__ */ _jwt(ZodJWT, params));
  },
  emoji(params) {
    return this.check(/* @__PURE__ */ _emoji(ZodEmoji, params));
  },
  guid(params) {
    return this.check(/* @__PURE__ */ _guid(ZodGUID, params));
  },
  uuid(params) {
    return this.check(/* @__PURE__ */ _uuid(ZodUUID, params));
  },
  uuidv4(params) {
    return this.check(/* @__PURE__ */ _uuidv4(ZodUUID, params));
  },
  uuidv6(params) {
    return this.check(/* @__PURE__ */ _uuidv6(ZodUUID, params));
  },
  uuidv7(params) {
    return this.check(/* @__PURE__ */ _uuidv7(ZodUUID, params));
  },
  nanoid(params) {
    return this.check(/* @__PURE__ */ _nanoid(ZodNanoID, params));
  },
  cuid(params) {
    return this.check(/* @__PURE__ */ _cuid(ZodCUID, params));
  },
  cuid2(params) {
    return this.check(/* @__PURE__ */ _cuid2(ZodCUID2, params));
  },
  ulid(params) {
    return this.check(/* @__PURE__ */ _ulid(ZodULID, params));
  },
  base64(params) {
    return this.check(/* @__PURE__ */ _base64(ZodBase64, params));
  },
  base64url(params) {
    return this.check(/* @__PURE__ */ _base64url(ZodBase64URL, params));
  },
  xid(params) {
    return this.check(/* @__PURE__ */ _xid(ZodXID, params));
  },
  ksuid(params) {
    return this.check(/* @__PURE__ */ _ksuid(ZodKSUID, params));
  },
  ipv4(params) {
    return this.check(/* @__PURE__ */ _ipv4(ZodIPv4, params));
  },
  ipv6(params) {
    return this.check(/* @__PURE__ */ _ipv6(ZodIPv6, params));
  },
  cidrv4(params) {
    return this.check(/* @__PURE__ */ _cidrv4(ZodCIDRv4, params));
  },
  cidrv6(params) {
    return this.check(/* @__PURE__ */ _cidrv6(ZodCIDRv6, params));
  },
  e164(params) {
    return this.check(/* @__PURE__ */ _e164(ZodE164, params));
  },
  datetime(params) {
    return this.check(/* @__PURE__ */ _isoDateTime(ZodISODateTime, params));
  },
  date(params) {
    return this.check(/* @__PURE__ */ _isoDate(ZodISODate, params));
  },
  time(params) {
    return this.check(/* @__PURE__ */ _isoTime(ZodISOTime, params));
  },
  duration(params) {
    return this.check(/* @__PURE__ */ _isoDuration(ZodISODuration, params));
  }
});
function string(params) {
  return /* @__PURE__ */ _string(ZodString, params);
}
const ZodStringFormat = /* @__PURE__ */ $constructor("ZodStringFormat", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  _ZodString.init(inst, def);
});
const ZodISODateTime = /* @__PURE__ */ $constructor("ZodISODateTime", (inst, def) => {
  $ZodISODateTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodISODate = /* @__PURE__ */ $constructor("ZodISODate", (inst, def) => {
  $ZodISODate.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodISOTime = /* @__PURE__ */ $constructor("ZodISOTime", (inst, def) => {
  $ZodISOTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodISODuration = /* @__PURE__ */ $constructor("ZodISODuration", (inst, def) => {
  $ZodISODuration.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodEmail = /* @__PURE__ */ $constructor("ZodEmail", (inst, def) => {
  $ZodEmail.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodGUID = /* @__PURE__ */ $constructor("ZodGUID", (inst, def) => {
  $ZodGUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodUUID = /* @__PURE__ */ $constructor("ZodUUID", (inst, def) => {
  $ZodUUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function uuid$1(params) {
  return /* @__PURE__ */ _uuid(ZodUUID, params);
}
const ZodURL = /* @__PURE__ */ $constructor("ZodURL", (inst, def) => {
  $ZodURL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodEmoji = /* @__PURE__ */ $constructor("ZodEmoji", (inst, def) => {
  $ZodEmoji.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodNanoID = /* @__PURE__ */ $constructor("ZodNanoID", (inst, def) => {
  $ZodNanoID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodCUID = /* @__PURE__ */ $constructor("ZodCUID", (inst, def) => {
  $ZodCUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodCUID2 = /* @__PURE__ */ $constructor("ZodCUID2", (inst, def) => {
  $ZodCUID2.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodULID = /* @__PURE__ */ $constructor("ZodULID", (inst, def) => {
  $ZodULID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodXID = /* @__PURE__ */ $constructor("ZodXID", (inst, def) => {
  $ZodXID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodKSUID = /* @__PURE__ */ $constructor("ZodKSUID", (inst, def) => {
  $ZodKSUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodIPv4 = /* @__PURE__ */ $constructor("ZodIPv4", (inst, def) => {
  $ZodIPv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodIPv6 = /* @__PURE__ */ $constructor("ZodIPv6", (inst, def) => {
  $ZodIPv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodCIDRv4 = /* @__PURE__ */ $constructor("ZodCIDRv4", (inst, def) => {
  $ZodCIDRv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodCIDRv6 = /* @__PURE__ */ $constructor("ZodCIDRv6", (inst, def) => {
  $ZodCIDRv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodBase64 = /* @__PURE__ */ $constructor("ZodBase64", (inst, def) => {
  $ZodBase64.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodBase64URL = /* @__PURE__ */ $constructor("ZodBase64URL", (inst, def) => {
  $ZodBase64URL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodE164 = /* @__PURE__ */ $constructor("ZodE164", (inst, def) => {
  $ZodE164.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodJWT = /* @__PURE__ */ $constructor("ZodJWT", (inst, def) => {
  $ZodJWT.init(inst, def);
  ZodStringFormat.init(inst, def);
});
const ZodNumber = /* @__PURE__ */ $constructor("ZodNumber", (inst, def) => {
  $ZodNumber.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => numberProcessor(inst, ctx, json, params);
  const bag = inst._zod.bag;
  inst.minValue = Math.max(bag.minimum ?? Number.NEGATIVE_INFINITY, bag.exclusiveMinimum ?? Number.NEGATIVE_INFINITY) ?? null;
  inst.maxValue = Math.min(bag.maximum ?? Number.POSITIVE_INFINITY, bag.exclusiveMaximum ?? Number.POSITIVE_INFINITY) ?? null;
  inst.isInt = (bag.format ?? "").includes("int") || Number.isSafeInteger(bag.multipleOf ?? 0.5);
  inst.isFinite = true;
  inst.format = bag.format ?? null;
}, {
  gt(value, params) {
    return this.check(/* @__PURE__ */ _gt(value, params));
  },
  gte(value, params) {
    return this.check(/* @__PURE__ */ _gte(value, params));
  },
  min(value, params) {
    return this.check(/* @__PURE__ */ _gte(value, params));
  },
  lt(value, params) {
    return this.check(/* @__PURE__ */ _lt(value, params));
  },
  lte(value, params) {
    return this.check(/* @__PURE__ */ _lte(value, params));
  },
  max(value, params) {
    return this.check(/* @__PURE__ */ _lte(value, params));
  },
  int(params) {
    return this.check(int(params));
  },
  safe(params) {
    return this.check(int(params));
  },
  positive(params) {
    return this.check(/* @__PURE__ */ _gt(0, params));
  },
  nonnegative(params) {
    return this.check(/* @__PURE__ */ _gte(0, params));
  },
  negative(params) {
    return this.check(/* @__PURE__ */ _lt(0, params));
  },
  nonpositive(params) {
    return this.check(/* @__PURE__ */ _lte(0, params));
  },
  multipleOf(value, params) {
    return this.check(/* @__PURE__ */ _multipleOf(value, params));
  },
  step(value, params) {
    return this.check(/* @__PURE__ */ _multipleOf(value, params));
  },
  finite() {
    return this;
  }
});
function number(params) {
  return /* @__PURE__ */ _number(ZodNumber, params);
}
const ZodNumberFormat = /* @__PURE__ */ $constructor("ZodNumberFormat", (inst, def) => {
  $ZodNumberFormat.init(inst, def);
  ZodNumber.init(inst, def);
});
function int(params) {
  return /* @__PURE__ */ _int(ZodNumberFormat, params);
}
const ZodBoolean = /* @__PURE__ */ $constructor("ZodBoolean", (inst, def) => {
  $ZodBoolean.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => booleanProcessor(inst, ctx, json);
});
function boolean(params) {
  return /* @__PURE__ */ _boolean(ZodBoolean, params);
}
const ZodNull = /* @__PURE__ */ $constructor("ZodNull", (inst, def) => {
  $ZodNull.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nullProcessor(inst, ctx, json);
});
function _null(params) {
  return /* @__PURE__ */ _null$1(ZodNull, params);
}
const ZodUnknown = /* @__PURE__ */ $constructor("ZodUnknown", (inst, def) => {
  $ZodUnknown.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unknownProcessor();
});
function unknown() {
  return /* @__PURE__ */ _unknown(ZodUnknown);
}
const ZodNever = /* @__PURE__ */ $constructor("ZodNever", (inst, def) => {
  $ZodNever.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => neverProcessor(inst, ctx, json);
});
function never(params) {
  return /* @__PURE__ */ _never(ZodNever, params);
}
const ZodArray = /* @__PURE__ */ $constructor("ZodArray", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodArray.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => arrayProcessor(inst, ctx, json, params);
  inst.element = def.element;
}, {
  min(n, params) {
    return this.check(/* @__PURE__ */ _minLength(n, params));
  },
  nonempty(params) {
    return this.check(/* @__PURE__ */ _minLength(1, params));
  },
  max(n, params) {
    return this.check(/* @__PURE__ */ _maxLength(n, params));
  },
  length(n, params) {
    return this.check(/* @__PURE__ */ _length(n, params));
  },
  unwrap() {
    return this.element;
  }
});
function array(element, params) {
  return /* @__PURE__ */ _array(ZodArray, element, params);
}
const ZodObject = /* @__PURE__ */ $constructor("ZodObject", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodObjectJIT.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => objectProcessor(inst, ctx, json, params);
  installLazyProp(inst, "shape", (self) => self._zod.def.shape, false);
}, {
  keyof() {
    return _enum(Object.keys(this._zod.def.shape));
  },
  catchall(catchall) {
    return this.clone({ ...this._zod.def, catchall });
  },
  passthrough() {
    return this.clone({ ...this._zod.def, catchall: unknown() });
  },
  loose() {
    return this.clone({ ...this._zod.def, catchall: unknown() });
  },
  strict() {
    return this.clone({ ...this._zod.def, catchall: never() });
  },
  strip() {
    return this.clone({ ...this._zod.def, catchall: void 0 });
  },
  extend(incoming) {
    return extend(this, incoming);
  },
  safeExtend(incoming) {
    return safeExtend(this, incoming);
  },
  merge(other) {
    return merge(this, other);
  },
  pick(mask) {
    return pick(this, mask);
  },
  omit(mask) {
    return omit(this, mask);
  },
  partial(...args) {
    return partial(ZodOptional, this, args[0]);
  },
  exactPartial(...args) {
    return partial(ZodExactOptional, this, args[0], "exactPartial");
  },
  required(...args) {
    return required(ZodNonOptional, this, args[0]);
  }
});
function object(shape, params) {
  const def = {
    type: "object",
    shape: shape ?? {},
    ...normalizeParams(params)
  };
  return new ZodObject(def);
}
function strictObject(shape, params) {
  return new ZodObject({
    type: "object",
    shape,
    catchall: never(),
    ...normalizeParams(params)
  });
}
const ZodUnion = /* @__PURE__ */ $constructor("ZodUnion", (inst, def) => {
  $ZodUnion.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unionProcessor(inst, ctx, json, params);
  inst.options = def.options;
});
function union(options, params) {
  return new ZodUnion({
    type: "union",
    options,
    ...normalizeParams(params)
  });
}
const ZodDiscriminatedUnion = /* @__PURE__ */ $constructor("ZodDiscriminatedUnion", (inst, def) => {
  ZodUnion.init(inst, def);
  $ZodDiscriminatedUnion.init(inst, def);
});
function discriminatedUnion(discriminator, options, params) {
  return new ZodDiscriminatedUnion({
    type: "union",
    options,
    discriminator,
    ...normalizeParams(params)
  });
}
const ZodIntersection = /* @__PURE__ */ $constructor("ZodIntersection", (inst, def) => {
  $ZodIntersection.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => intersectionProcessor(inst, ctx, json, params);
});
function intersection(left, right) {
  return new ZodIntersection({
    type: "intersection",
    left,
    right
  });
}
const ZodTuple = /* @__PURE__ */ $constructor("ZodTuple", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodTuple.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => tupleProcessor(inst, ctx, json, params);
}, {
  rest(rest) {
    return this.clone({
      ...this._zod.def,
      rest
    });
  },
  partial() {
    const def = this._zod.def;
    if (def.checks?.length)
      throw new Error(".partial() cannot be used on tuple schemas containing refinements");
    return this.clone({
      ...def,
      items: def.items.map((item) => new ZodOptional({ type: "optional", innerType: item }))
    });
  }
});
function tuple(items, _paramsOrRest, _params) {
  const hasRest = _paramsOrRest instanceof $ZodType;
  const params = hasRest ? _params : _paramsOrRest;
  const rest = hasRest ? _paramsOrRest : null;
  return new ZodTuple({
    type: "tuple",
    items,
    rest,
    ...normalizeParams(params)
  });
}
const ZodRecord = /* @__PURE__ */ $constructor("ZodRecord", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodRecord.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => recordProcessor(inst, ctx, json, params);
  inst.keyType = def.keyType;
  inst.valueType = def.valueType;
});
function record(keyType, valueType, params) {
  if (!valueType || !valueType._zod) {
    return new ZodRecord({
      type: "record",
      keyType: string(),
      valueType: keyType,
      ...normalizeParams(valueType)
    });
  }
  return new ZodRecord({
    type: "record",
    keyType,
    valueType,
    ...normalizeParams(params)
  });
}
function partialRecord(keyType, valueType, params) {
  return new ZodRecord({
    type: "record",
    keyType,
    valueType,
    ...normalizeParams(params),
    partial: true
  });
}
const ZodEnum = /* @__PURE__ */ $constructor("ZodEnum", (inst, def) => {
  $ZodEnum.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => enumProcessor(inst, ctx, json);
  inst.enum = def.entries;
  inst.options = Object.values(def.entries);
  const keys = new Set(Object.keys(def.entries));
  inst.extract = (values, params) => {
    const newEntries = {};
    for (const value of values) {
      if (keys.has(value)) {
        newEntries[value] = def.entries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...normalizeParams(params),
      entries: newEntries
    });
  };
  inst.exclude = (values, params) => {
    const newEntries = { ...def.entries };
    for (const value of values) {
      if (keys.has(value)) {
        delete newEntries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...normalizeParams(params),
      entries: newEntries
    });
  };
});
function _enum(values, params) {
  const entries = Array.isArray(values) ? Object.fromEntries(values.map((v) => [v, v])) : values;
  return new ZodEnum({
    type: "enum",
    entries,
    ...normalizeParams(params)
  });
}
const ZodLiteral = /* @__PURE__ */ $constructor("ZodLiteral", (inst, def) => {
  $ZodLiteral.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => literalProcessor(inst, ctx, json, params);
  inst.values = new Set(def.values);
  Object.defineProperty(inst, "value", {
    get() {
      if (def.values.length > 1) {
        throw new Error("This schema contains multiple valid literal values. Use `.values` instead.");
      }
      return def.values[0];
    }
  });
});
function literal(value, params) {
  return new ZodLiteral({
    type: "literal",
    values: Array.isArray(value) ? value : [value],
    ...normalizeParams(params)
  });
}
const ZodTransform = /* @__PURE__ */ $constructor("ZodTransform", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodTransform.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => transformProcessor(inst, ctx, json, params);
  inst._zod.parse = (payload, _ctx) => {
    if (_ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    payload.addIssue = (issue$1) => {
      if (typeof issue$1 === "string") {
        payload.issues.push(issue(issue$1, payload.value, def));
      } else {
        const _issue = issue$1;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        if (!("input" in _issue))
          _issue.input = payload.value;
        _issue.inst ?? (_issue.inst = inst);
        payload.issues.push(issue(_issue));
      }
    };
    const output = def.transform(payload.value, payload);
    if (output instanceof Promise) {
      return output.then((output2) => {
        payload.value = output2;
        return payload;
      });
    }
    payload.value = output;
    return payload;
  };
});
function transform(fn) {
  return new ZodTransform({
    type: "transform",
    transform: fn
  });
}
const ZodOptional = /* @__PURE__ */ $constructor("ZodOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function optional(innerType) {
  return new ZodOptional({
    type: "optional",
    innerType
  });
}
const ZodExactOptional = /* @__PURE__ */ $constructor("ZodExactOptional", (inst, def) => {
  $ZodExactOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function exactOptional(innerType) {
  return new ZodExactOptional({
    type: "optional",
    innerType
  });
}
const ZodNullable = /* @__PURE__ */ $constructor("ZodNullable", (inst, def) => {
  $ZodNullable.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nullableProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nullable(innerType) {
  return new ZodNullable({
    type: "nullable",
    innerType
  });
}
const ZodDefault = /* @__PURE__ */ $constructor("ZodDefault", (inst, def) => {
  $ZodDefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => defaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeDefault = inst.unwrap;
});
function _default(innerType, defaultValue) {
  return new ZodDefault({
    type: "default",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : shallowClone(defaultValue);
    }
  });
}
const ZodPrefault = /* @__PURE__ */ $constructor("ZodPrefault", (inst, def) => {
  $ZodPrefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => prefaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function prefault(innerType, defaultValue) {
  return new ZodPrefault({
    type: "prefault",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : shallowClone(defaultValue);
    }
  });
}
const ZodNonOptional = /* @__PURE__ */ $constructor("ZodNonOptional", (inst, def) => {
  $ZodNonOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nonoptionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nonoptional(innerType, params) {
  return new ZodNonOptional({
    type: "nonoptional",
    innerType,
    ...normalizeParams(params)
  });
}
const ZodCatch = /* @__PURE__ */ $constructor("ZodCatch", (inst, def) => {
  $ZodCatch.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => catchProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeCatch = inst.unwrap;
});
function _catch(innerType, catchValue) {
  return new ZodCatch({
    type: "catch",
    innerType,
    catchValue: typeof catchValue === "function" ? catchValue : constantCatch(catchValue)
  });
}
const ZodPipe = /* @__PURE__ */ $constructor("ZodPipe", (inst, def) => {
  $ZodPipe.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => pipeProcessor(inst, ctx, json, params);
  inst.in = def.in;
  inst.out = def.out;
});
function pipe(in_, out) {
  return new ZodPipe({
    type: "pipe",
    in: in_,
    out
    // ...util.normalizeParams(params),
  });
}
const ZodReadonly = /* @__PURE__ */ $constructor("ZodReadonly", (inst, def) => {
  $ZodReadonly.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => readonlyProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function readonly(innerType) {
  return new ZodReadonly({
    type: "readonly",
    innerType
  });
}
const ZodCustom = /* @__PURE__ */ $constructor("ZodCustom", (inst, def) => {
  $ZodCustom.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => customProcessor(inst, ctx, json, params);
});
function refine(fn, _params = {}) {
  return /* @__PURE__ */ _refine(ZodCustom, fn, _params);
}
function superRefine(fn, params) {
  return /* @__PURE__ */ _superRefine(fn, params);
}
function datetime(params) {
  return /* @__PURE__ */ _isoDateTime(ZodISODateTime, params);
}
const IPC_CHANNELS = Object.freeze({
  request: "case-redactor:request:v1",
  cancel: "case-redactor:cancel:v1"
});
const DEFAULT_TIMEOUT_MS = 5e3;
const MAX_TIMEOUT_MS = 3e4;
const uuidSchema = string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const timeoutSchema = number().int().min(1).max(MAX_TIMEOUT_MS);
const ERROR_MESSAGES = Object.freeze({
  INVALID_REQUEST: "请求格式不符合约定。",
  UNSUPPORTED_VERSION: "不支持此通信协议版本。",
  UNKNOWN_METHOD: "不支持此操作。",
  FORBIDDEN: "此页面无权执行该操作。",
  INVALID_RESPONSE: "响应格式不符合约定。",
  INTERNAL_ERROR: "操作未能完成。",
  CANCELLED: "操作已取消。",
  TIMEOUT: "操作已超时。",
  DUPLICATE_REQUEST: "请求标识已使用。",
  RESOURCE_LIMIT: "请求数量已达上限。",
  TRANSPORT_ERROR: "通信连接不可用。",
  PROTOCOL_ERROR: "通信协议校验失败。",
  RUNTIME_INTEGRITY: "运行环境完整性校验失败。",
  MODEL_LOAD_FAILED: "模型加载失败。",
  ISOLATION_REQUIRED: "缺少必要的进程隔离。",
  MEMORY_LIMIT: "运行内存不足。",
  PDF_ENCRYPTED: "PDF 已加密，无法读取。",
  INVALID_PDF: "PDF 文件无效或已损坏。",
  DOCUMENT_LIMIT_EXCEEDED: "文档超出处理限制。",
  MARKITDOWN_RUNTIME_INTEGRITY: "MarkItDown 运行环境完整性校验失败。"
});
const errorCodeSchema = _enum(Object.keys(ERROR_MESSAGES));
const errorSchema$1 = union(Object.keys(ERROR_MESSAGES).map((code) => strictObject({
  code: literal(code),
  message: literal(ERROR_MESSAGES[code])
})));
const failureSchema = strictObject({
  protocolVersion: literal(1),
  requestId: uuidSchema.nullable(),
  ok: literal(false),
  error: errorSchema$1
});
const statusSchema = strictObject({
  application: literal("case-redactor"),
  ipcVersion: literal(1),
  core: literal("not-connected")
});
strictObject({
  protocolVersion: literal(1),
  requestId: uuidSchema,
  method: literal("app.status"),
  params: strictObject({}),
  timeoutMs: timeoutSchema
});
const statusResponseSchema = discriminatedUnion("ok", [
  strictObject({ protocolVersion: literal(1), requestId: uuidSchema, ok: literal(true), result: statusSchema }),
  failureSchema
]);
strictObject({
  protocolVersion: literal(1),
  requestId: uuidSchema,
  targetRequestId: uuidSchema
});
const cancelResponseSchema = discriminatedUnion("ok", [
  strictObject({
    protocolVersion: literal(1),
    requestId: uuidSchema,
    ok: literal(true),
    result: strictObject({ cancelled: boolean() })
  }),
  failureSchema
]);
const statusOptionsSchema = strictObject({ requestId: uuidSchema, timeoutMs: timeoutSchema.optional() });
const cancelOptionsSchema = strictObject({ requestId: uuidSchema, targetRequestId: uuidSchema });
function correlationId(raw) {
  if (typeof raw !== "object" || raw === null) return null;
  const parsed = uuidSchema.safeParse(raw.requestId);
  return parsed.success ? parsed.data : null;
}
function failure(requestId, code) {
  return { protocolVersion: 1, requestId, ok: false, error: { code, message: ERROR_MESSAGES[code] } };
}
function checkedResponse(schema, raw, requestId) {
  const parsed = schema.safeParse(raw);
  if (!parsed.success || parsed.data.requestId !== requestId) return failure(requestId, "INVALID_RESPONSE");
  return parsed.data;
}
async function boundedCall(call, schema, requestId, timeoutMs, onStop = () => {
}, signal) {
  return await new Promise((resolve) => {
    let settled = false;
    const finish = (response) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(response);
    };
    const deadline = performance.now() + timeoutMs;
    const expire = () => {
      if (!settled) {
        finish(failure(requestId, "TIMEOUT"));
        onStop();
      }
    };
    const timer = setTimeout(expire, timeoutMs);
    void Promise.resolve().then(call).then((raw) => {
      if (performance.now() >= deadline) expire();
      else finish(checkedResponse(schema, raw, requestId));
    }).catch(() => finish(failure(requestId, "TRANSPORT_ERROR")));
  });
}
function createBridge(invoke) {
  const cancel = async (raw) => {
    const parsed = cancelOptionsSchema.safeParse(raw);
    if (!parsed.success) return failure(correlationId(raw), "INVALID_REQUEST");
    const input = parsed.data;
    return await boundedCall(
      () => invoke(IPC_CHANNELS.cancel, { protocolVersion: 1, ...input }),
      cancelResponseSchema,
      input.requestId,
      1e3
    );
  };
  const getStatus = async (raw) => {
    const parsed = statusOptionsSchema.safeParse(raw);
    if (!parsed.success) return failure(correlationId(raw), "INVALID_REQUEST");
    const { requestId, timeoutMs = DEFAULT_TIMEOUT_MS } = parsed.data;
    return await boundedCall(
      () => invoke(IPC_CHANNELS.request, { protocolVersion: 1, requestId, method: "app.status", params: {}, timeoutMs }),
      statusResponseSchema,
      requestId,
      timeoutMs + 100,
      () => {
        void cancel({ requestId: crypto.randomUUID(), targetRequestId: requestId });
      }
    );
  };
  return Object.freeze({ getStatus, cancel });
}
const pdfReasonSchema = _enum([
  "NO_TEXT_LAYER",
  "SPARSE_TEXT",
  "GARBLED_TEXT",
  "REPEATED_GLYPHS",
  "IMAGE_DOMINANT",
  "MARKITDOWN_FAILED",
  "TEXT_LOSS"
]);
const reasons = array(pdfReasonSchema).max(7);
const pdfPageMetricSchema = strictObject({
  page: number().int().min(1).max(200),
  chars: number().int().min(0).max(1e6),
  badChars: number().int().min(0).max(1e6),
  imageCoveragePermille: number().int().min(0).max(1e3),
  reasons
});
const pdfQualitySchema = strictObject({
  policyVersion: literal("pdf-text-v1"),
  pageCount: number().int().min(1).max(200),
  totalChars: number().int().min(0).max(2e8),
  reasons: reasons.min(1),
  pages: array(pdfPageMetricSchema).min(1).max(200)
});
function samplePageNumbers(pageCount) {
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 200) throw new RangeError("INVALID_PAGE_COUNT");
  return [.../* @__PURE__ */ new Set([1, Math.ceil(pageCount / 4), Math.ceil(pageCount / 2), Math.ceil(3 * pageCount / 4), pageCount])].sort((a, b) => a - b);
}
const sampleReasons = /* @__PURE__ */ new Set(["NO_TEXT_LAYER", "SPARSE_TEXT", "GARBLED_TEXT", "REPEATED_GLYPHS", "IMAGE_DOMINANT"]);
function preferredPdfEngine(samples) {
  return samples.some((page2) => page2.reasons.some((reason) => sampleReasons.has(reason))) ? "mineru" : "markitdown";
}
const pdfSampleResultSchema = strictObject({
  policyVersion: literal("pdf-route-v1"),
  pageCount: number().int().min(1).max(200),
  totalChars: number().int().min(0).max(5e6),
  samplePages: array(number().int().min(1).max(200)).min(1).max(5),
  pages: array(pdfPageMetricSchema).min(1).max(5),
  reasons,
  preferredEngine: _enum(["markitdown", "mineru"]),
  sourceSha256: string().regex(/^[a-f0-9]{64}$/)
}).superRefine((value, ctx) => {
  const issue2 = (message) => ctx.addIssue({ code: "custom", message });
  if (value.pages.some((page2) => page2.badChars > page2.chars)) issue2("badChars exceeds chars");
  if (JSON.stringify(value.samplePages) !== JSON.stringify(samplePageNumbers(value.pageCount))) issue2("sample pages mismatch");
  if (JSON.stringify(value.pages.map((page2) => page2.page)) !== JSON.stringify(value.samplePages)) issue2("page metrics mismatch");
  if (value.totalChars !== value.pages.reduce((sum, page2) => sum + page2.chars, 0)) issue2("total chars mismatch");
  const aggregated = [...new Set(value.pages.flatMap((page2) => page2.reasons))].sort();
  if (JSON.stringify(value.reasons) !== JSON.stringify(aggregated)) issue2("sample reasons mismatch");
  if (value.preferredEngine !== preferredPdfEngine(value.pages)) issue2("preferred engine mismatch");
});
strictObject({
  schemaVersion: literal(1),
  engine: literal("mineru"),
  state: literal("pending-runtime"),
  workspaceId: uuidSchema,
  materialId: uuidSchema,
  jobId: uuidSchema,
  sourceSha256: string().regex(/^[a-f0-9]{64}$/),
  quality: pdfQualitySchema
});
const sha$4 = string().regex(/^[a-f0-9]{64}$/), coord = number().min(-1e6).max(1e6);
const artifact = strictObject({ path: string().regex(/^(?:document\.md|pages\/page-\d{4}\.png|crops\/p\d{4}-b\d{4}\.png)$/), sha256: sha$4, bytes: number().int().min(1).max(32 * 1024 * 1024) });
const bbox$1 = tuple([coord, coord, coord, coord]);
const page$2 = strictObject({
  page: number().int().min(1).max(20),
  width: number().int().min(1).max(2400),
  height: number().int().min(1).max(2400),
  pdfWidth: number().positive().max(14400),
  pdfHeight: number().positive().max(14400),
  rotation: union([literal(0), literal(90), literal(180), literal(270)]),
  cropBox: bbox$1,
  pixelToPdf: tuple([coord, coord, coord, coord, coord, coord]),
  image: artifact
});
function inertTableHtml(value) {
  if (!value.startsWith("<table>") || !value.endsWith("</table>")) return false;
  const stack = [];
  const tokens = value.match(/<[^>]*>|[^<]+/g) ?? [];
  if (tokens.join("") !== value) return false;
  for (const token of tokens) {
    if (!token.startsWith("<")) continue;
    const m = /^<(\/?)(table|thead|tbody|tfoot|tr|td|th|br)((?: (?:colspan|rowspan)="(?:[1-9]|[1-9][0-9]|100)")*)>$/.exec(token);
    if (!m || m[3] && !["td", "th"].includes(m[2])) return false;
    if (m[2] === "br") {
      if (m[1] || m[3]) return false;
      continue;
    }
    if (m[1]) {
      if (m[3] || stack.pop() !== m[2]) return false;
    } else stack.push(m[2]);
  }
  return stack.length === 0;
}
const block = strictObject({
  id: string().regex(/^p\d{4}-b\d{4}$/),
  kind: _enum(["paragraph", "table", "image"]),
  sourceType: string().min(1).max(64).regex(/^[a-z_]+$/),
  page: number().int().min(1).max(20),
  bbox: bbox$1,
  pdfQuad: tuple([coord, coord, coord, coord, coord, coord, coord, coord]),
  text: string().max(1e6),
  html: string().max(1e6).nullable(),
  crop: artifact.nullable()
});
strictObject({
  schemaVersion: literal(1),
  engine: literal("mineru"),
  productionReady: literal(false),
  sourceSha256: sha$4,
  pageCount: number().int().min(1).max(20),
  markdown: artifact,
  pages: array(page$2).min(1).max(20),
  blocks: array(block).max(4e4)
}).superRefine((doc, ctx) => {
  const invalid = () => ctx.addIssue({ code: "custom", message: "Invalid OCR provenance" });
  if (doc.pages.length !== doc.pageCount || doc.markdown.path !== "document.md") invalid();
  const ids = /* @__PURE__ */ new Set(), paths = /* @__PURE__ */ new Set(["document.md"]);
  let total = doc.markdown.bytes;
  for (const [i, p] of doc.pages.entries()) {
    if (p.page !== i + 1 || p.image.path !== `pages/page-${String(p.page).padStart(4, "0")}.png` || p.cropBox[0] >= p.cropBox[2] || p.cropBox[1] >= p.cropBox[3]) invalid();
    const [a, b, c, d] = p.pixelToPdf;
    if (Math.abs(a * d - b * c) < 1e-12) invalid();
    paths.add(p.image.path);
    total += p.image.bytes;
  }
  const counts = /* @__PURE__ */ new Map();
  for (const b of doc.blocks) {
    const p = doc.pages[b.page - 1], n = (counts.get(b.page) ?? 0) + 1;
    counts.set(b.page, n);
    if (n > 2e3 || ids.has(b.id) || !b.id.startsWith(`p${String(b.page).padStart(4, "0")}-`)) {
      invalid();
      continue;
    }
    ids.add(b.id);
    if (!p) {
      invalid();
      continue;
    }
    const [x0, y0, x1, y1] = b.bbox;
    if (x0 < 0 || y0 < 0 || x1 > p.width || y1 > p.height || x0 >= x1 || y0 >= y1) invalid();
    const [a, c, bm, d, e, f] = p.pixelToPdf;
    for (const [i, [x, y]] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].entries()) {
      if (Math.abs(b.pdfQuad[i * 2] - (a * x + bm * y + e)) > 0.02 || Math.abs(b.pdfQuad[i * 2 + 1] - (c * x + d * y + f)) > 0.02) invalid();
    }
    if (b.kind === "table" ? b.html === null || !inertTableHtml(b.html) : b.html !== null) invalid();
    if (b.kind === "paragraph" ? b.crop !== null : b.crop === null) invalid();
    if (b.crop) {
      if (b.crop.path !== `crops/${b.id}.png` || paths.has(b.crop.path)) invalid();
      paths.add(b.crop.path);
      total += b.crop.bytes;
    }
  }
  if (total > 256 * 1024 * 1024) invalid();
});
const LOW_CONFIDENCE_MEAN_LOGPROB_MILLI = -1500;
const sampleComparisonSchema = strictObject({
  page: number().int().min(1).max(200),
  sample: strictObject({
    chars: number().int().min(0).max(1e6),
    badChars: number().int().min(0).max(1e6),
    imageCoveragePermille: number().int().min(0).max(1e3),
    reasons: array(pdfReasonSchema).max(7)
  }),
  ocr: strictObject({
    chars: number().int().min(0).max(1e6),
    badChars: number().int().min(0).max(1e6),
    meanLogprobMilli: number().int().min(-1e6).max(0).nullable()
  }),
  verdict: _enum(["recovered", "ocr-thin", "ocr-empty", "both-empty", "consistent"])
});
const confidenceReasonSchema = _enum(["LOGPROBS_UNAVAILABLE", "MODEL_GENERATE_UNAVAILABLE", "SCORED_OUTPUT_UNAVAILABLE", "SCORED_PATCH_FAILED"]);
const confidenceSchema = strictObject({
  available: boolean(),
  tokenCount: number().int().min(0).max(4e10),
  meanLogprobMilli: number().int().min(-1e6).max(0).nullable(),
  minLogprobMilli: number().int().min(-1e6).max(0).nullable(),
  perplexityMilli: number().int().min(1e3).max(1e9).nullable(),
  scoredBlocks: number().int().min(0).max(4e4),
  totalBlocks: number().int().min(0).max(4e4),
  reason: confidenceReasonSchema.nullable()
});
function validConfidence(value) {
  if (value.scoredBlocks > value.totalBlocks) return false;
  if (value.available) return value.reason === null && value.tokenCount > 0 && value.meanLogprobMilli !== null && value.minLogprobMilli !== null && value.perplexityMilli !== null && value.minLogprobMilli <= value.meanLogprobMilli && value.minLogprobMilli <= 0;
  return value.reason !== null && value.tokenCount === 0 && value.meanLogprobMilli === null && value.minLogprobMilli === null && value.perplexityMilli === null;
}
const pageQualitySchema = strictObject({
  page: number().int().min(1).max(20),
  chars: number().int().min(0).max(1e6),
  badChars: number().int().min(0).max(1e6),
  blank: boolean(),
  lowConfidence: boolean(),
  confidence: confidenceSchema
});
const ocrQualityBase = strictObject({
  policyVersion: literal("ocr-quality-v1"),
  pageCount: number().int().min(1).max(20),
  totalChars: number().int().min(0).max(2e7),
  totalBadChars: number().int().min(0).max(2e7),
  blankRatePermille: number().int().min(0).max(1e3),
  garbledRatePermille: number().int().min(0).max(1e3),
  blankPages: array(number().int().min(1).max(20)).max(20),
  lowConfidencePages: array(number().int().min(1).max(20)).max(20),
  confidence: confidenceSchema,
  pages: array(pageQualitySchema).min(1).max(20)
});
const ocrQualitySchema = ocrQualityBase.superRefine((quality, ctx) => {
  const invalid = () => ctx.addIssue({ code: "custom", message: "Invalid OCR quality report" });
  if (quality.pages.length !== quality.pageCount) return invalid();
  for (const [index, page2] of quality.pages.entries()) {
    if (page2.page !== index + 1 || page2.badChars > page2.chars || page2.blank !== (page2.chars === 0) || !validConfidence(page2.confidence)) return invalid();
    const low = page2.chars > 0 && page2.confidence.available && page2.confidence.meanLogprobMilli !== null && page2.confidence.meanLogprobMilli <= LOW_CONFIDENCE_MEAN_LOGPROB_MILLI;
    if (page2.lowConfidence !== low) return invalid();
  }
  if (quality.totalChars !== quality.pages.reduce((sum, page2) => sum + page2.chars, 0)) return invalid();
  if (quality.totalBadChars !== quality.pages.reduce((sum, page2) => sum + page2.badChars, 0)) return invalid();
  const blanks = quality.pages.filter((page2) => page2.blank).map((page2) => page2.page), lows = quality.pages.filter((page2) => page2.lowConfidence).map((page2) => page2.page);
  if (JSON.stringify(quality.blankPages) !== JSON.stringify(blanks) || JSON.stringify(quality.lowConfidencePages) !== JSON.stringify(lows)) return invalid();
  if (quality.blankRatePermille !== Math.floor(blanks.length * 1e3 / quality.pageCount)) return invalid();
  if (quality.garbledRatePermille !== (quality.totalChars === 0 ? 0 : Math.floor(quality.totalBadChars * 1e3 / quality.totalChars))) return invalid();
  if (quality.confidence.totalBlocks !== quality.pages.reduce((sum, page2) => sum + page2.confidence.totalBlocks, 0)) return invalid();
  if (quality.confidence.scoredBlocks !== quality.pages.reduce((sum, page2) => sum + page2.confidence.scoredBlocks, 0)) return invalid();
  if (!validConfidence(quality.confidence)) return invalid();
  const scored = quality.pages.map((page2) => page2.confidence).filter((item) => item.available);
  if (quality.confidence.available) {
    if (quality.confidence.tokenCount !== scored.reduce((sum, item) => sum + item.tokenCount, 0)) return invalid();
    if (quality.confidence.minLogprobMilli !== Math.min(...scored.map((item) => item.minLogprobMilli))) return invalid();
  } else if (quality.confidence.scoredBlocks !== 0) return invalid();
});
strictObject({
  engine: literal("mineru"),
  state: literal("ocr-complete"),
  output: literal("ocr.json"),
  sha256: sha$4,
  bytes: number().int().min(1).max(1048576),
  sourceSha256: sha$4,
  pageCount: number().int().min(1).max(20),
  quality: ocrQualitySchema,
  productionReady: literal(false)
}).superRefine((result, ctx) => {
  if (result.quality.pageCount !== result.pageCount) ctx.addIssue({ code: "custom", message: "Invalid OCR quality provenance" });
});
const ocrQualityReportSchema = strictObject({
  ...ocrQualityBase.shape,
  sampleComparison: array(sampleComparisonSchema).min(1).max(5).nullable()
});
const routeModeSchema = _enum(["auto", "force-markitdown", "force-mineru"]);
const routeEngineSchema = _enum(["markitdown", "mineru"]);
const routeEngineVersions = Object.freeze({ markitdown: "0.1.7", mineru: "3.4.5" });
strictObject({
  workspaceId: uuidSchema,
  materialId: uuidSchema,
  mode: routeModeSchema,
  timeoutMs: number().int().min(1).max(84e4).default(84e4)
});
const attemptSchema = strictObject({
  engine: routeEngineSchema,
  engineVersion: _enum(["0.1.7", "3.4.5"]),
  durationMs: number().int().nonnegative(),
  status: _enum(["succeeded", "failed", "quality-rejected"]),
  jobId: uuidSchema.nullable(),
  errorCode: errorCodeSchema.optional(),
  reasons: array(pdfReasonSchema).min(1).max(7).optional()
}).superRefine((a, ctx) => {
  if (a.engineVersion !== routeEngineVersions[a.engine] || a.jobId === null && a.status !== "failed" || a.status === "succeeded" && (a.errorCode || a.reasons) || a.status === "failed" && (!a.errorCode || a.reasons) || a.status === "quality-rejected" && (a.engine !== "markitdown" || a.errorCode !== "INVALID_RESPONSE"))
    ctx.addIssue({ code: "custom", message: "Invalid attempt" });
});
const common = {
  schemaVersion: literal(1),
  policyVersion: literal("pdf-route-v1"),
  workspaceId: uuidSchema,
  materialId: uuidSchema,
  routeJobId: uuidSchema,
  completedAt: datetime(),
  durationMs: number().int().nonnegative(),
  mode: routeModeSchema,
  attempts: array(attemptSchema).max(2),
  status: _enum(["succeeded", "failed", "cancelled"]),
  finalEngine: routeEngineSchema.nullable(),
  errorCode: errorCodeSchema.optional(),
  failureStage: _enum(["sampling", "before-engine", "engine"]).optional(),
  productionReady: literal(false)
};
const artifactSchema = strictObject({ jobId: uuidSchema, output: _enum(["document.md", "ocr.json"]), sha256: string().regex(/^[a-f0-9]{64}$/), bytes: number().int().min(0).max(32 * 1024 * 1024) });
const fallbackCodes = /* @__PURE__ */ new Set(["INTERNAL_ERROR", "TRANSPORT_ERROR", "TIMEOUT", "MODEL_LOAD_FAILED", "MEMORY_LIMIT"]);
function validEmptyAttempts(route) {
  return route.attempts.length > 0 || route.status !== "succeeded" && (route.failureStage === "sampling" || route.failureStage === "before-engine" && (route.status === "cancelled" && route.errorCode === "CANCELLED" || route.status === "failed" && route.errorCode === "TIMEOUT"));
}
strictObject({
  ...common,
  sourceSha256: string().regex(/^[a-f0-9]{64}$/),
  sample: pdfSampleResultSchema.nullable(),
  quality: ocrQualityReportSchema.optional(),
  artifact: artifactSchema.optional()
}).superRefine((r, ctx) => {
  const invalid = () => ctx.addIssue({ code: "custom", message: "Invalid route provenance" }), last = r.attempts.at(-1);
  if (new Set(r.attempts.map((a) => a.engine)).size !== r.attempts.length) invalid();
  if (r.attempts.some((a) => a.jobId === r.routeJobId) || new Set(r.attempts.flatMap((a) => a.jobId ? [a.jobId] : [])).size !== r.attempts.filter((a) => a.jobId).length) invalid();
  if (r.mode !== "auto" && (r.sample !== null || r.attempts.length > 1 || r.attempts.some((a) => a.engine !== r.mode.slice(6)))) invalid();
  if (r.sample && r.sample.sourceSha256 !== r.sourceSha256) invalid();
  if (r.sample && r.attempts.length && r.attempts[0].engine !== r.sample.preferredEngine) invalid();
  if (r.attempts.length === 2 && r.attempts[0].status !== "quality-rejected" && !fallbackCodes.has(r.attempts[0].errorCode ?? "")) invalid();
  if (r.status === "succeeded") {
    if (!last || last.status !== "succeeded" || r.finalEngine !== last.engine || r.errorCode || r.failureStage || !r.artifact || r.artifact.jobId !== last.jobId || r.artifact.output !== (last.engine === "mineru" ? "ocr.json" : "document.md")) invalid();
  } else if (r.artifact || r.finalEngine !== null || !r.errorCode || !r.failureStage || r.attempts.some((a) => a.status === "succeeded")) invalid();
  if ((r.status === "succeeded" && r.finalEngine === "mineru") !== (r.quality !== void 0)) invalid();
  if (r.quality) {
    const comparison = r.quality.sampleComparison;
    if (r.quality.pageCount !== (r.sample ? r.sample.pageCount : r.quality.pageCount)) invalid();
    if (r.mode === "auto") {
      if (!r.sample || !comparison || comparison.length !== r.sample.samplePages.length) invalid();
      else if (comparison.some((item, index) => item.page !== r.sample.samplePages[index])) invalid();
    } else if (comparison !== null) invalid();
  }
  if (r.status === "cancelled" && r.errorCode !== "CANCELLED" || r.status === "failed" && r.errorCode === "CANCELLED") invalid();
  if (r.attempts.slice(0, -1).some((a) => a.status === "succeeded")) invalid();
  if (r.attempts.length && r.status !== "succeeded" && r.failureStage !== "engine") invalid();
  if (!validEmptyAttempts(r)) invalid();
});
const publicSample = strictObject({
  policyVersion: literal("pdf-route-v1"),
  pageCount: number().int().min(1).max(200),
  samplePages: array(number().int().min(1).max(200)).min(1).max(5),
  reasons: array(pdfReasonSchema).max(7),
  preferredEngine: routeEngineSchema
});
const routeSummarySchema = strictObject({ ...common, sample: publicSample.nullable(), quality: ocrQualityReportSchema.nullable() }).superRefine((r, ctx) => {
  const last = r.attempts.at(-1), invalid = () => ctx.addIssue({ code: "custom", message: "Invalid route summary" });
  if (new Set(r.attempts.map((a) => a.engine)).size !== r.attempts.length) invalid();
  if (r.status === "succeeded" ? !last || last.status !== "succeeded" || r.finalEngine !== last.engine || r.errorCode || r.failureStage : r.finalEngine !== null || !r.errorCode || !r.failureStage || r.attempts.some((a) => a.status === "succeeded")) invalid();
  if (r.status === "cancelled" && r.errorCode !== "CANCELLED" || r.status === "failed" && r.errorCode === "CANCELLED") invalid();
  if (!validEmptyAttempts(r)) invalid();
  if (r.mode !== "auto" && (r.sample || r.attempts.length > 1 || r.attempts.some((a) => a.engine !== r.mode.slice(6)))) invalid();
  if ((r.status === "succeeded" && r.finalEngine === "mineru") !== (r.quality !== null)) invalid();
  if (r.quality && r.mode === "auto" && (!r.quality.sampleComparison || r.quality.sampleComparison.length !== (r.sample?.samplePages.length ?? 0))) invalid();
  if (r.quality && r.mode !== "auto" && r.quality.sampleComparison !== null) invalid();
});
const importLimits = Object.freeze({
  fileBytes: 32 * 1024 * 1024,
  batchBytes: 2 * 1024 ** 3,
  workspaceBytes: 8 * 1024 ** 3,
  batchFiles: 64,
  workspaceFiles: 256,
  entries: 512,
  depth: 16,
  batches: 64
});
const importMessages = Object.freeze({
  IMPORT_PATH: "文件路径不符合本地导入边界。",
  IMPORT_LINK: "不允许导入链接或通过链接访问材料。",
  IMPORT_COLLISION: "内部目标已存在或目录类型不正确，未覆盖已有内容。",
  IMPORT_TYPE: "文件类型不支持，或文件内容与扩展名不一致。",
  IMPORT_LIMIT: "材料超过导入上限。请按界面列出的单文件、每批和案件限额缩小批次，或拆分案件后重试。",
  IMPORT_CHANGED: "导入过程中源文件发生变化，请确认文件已保存后重试。",
  IMPORT_INTEGRITY: "导入清单或副本完整性校验失败。",
  IMPORT_IO: "本地导入未完成，请检查文件占用、权限和可用空间。",
  IMPORT_DUPLICATE: "本批已包含这份材料，重复选择已跳过。",
  IMPORT_NO_WORKSPACE: "请先创建或打开工作区。",
  IMPORT_CANCELLED: "导入已停止，未提交本批结果。"
});
const importCodeSchema = _enum(Object.keys(importMessages));
const extensionSchema = _enum([".pdf", ".docx", ".txt", ".html", ".htm"]);
const shaSchema = string().regex(/^[a-f0-9]{64}$/);
const importNameSchema = string().min(1).max(255);
const importedDocumentSchema = strictObject({
  materialId: uuidSchema,
  name: importNameSchema,
  bytes: number().int().min(1).max(importLimits.fileBytes),
  sha256: shaSchema,
  extension: extensionSchema,
  importedAt: datetime()
});
const rejectionSchema = strictObject({ name: importNameSchema, code: importCodeSchema });
const batchSummarySchema = strictObject({
  batchId: uuidSchema,
  importedAt: datetime(),
  accepted: number().int().min(0).max(importLimits.batchFiles),
  rejected: array(rejectionSchema).max(importLimits.batchFiles)
});
const importViewSchema = strictObject({ documents: array(importedDocumentSchema).max(importLimits.workspaceFiles), lastBatch: batchSummarySchema.nullable() });
const sourceRecordSchema = importedDocumentSchema.extend({
  sourcePath: string().min(1).max(1024),
  selectionRoot: string().min(1).max(1024),
  relativeSource: string().min(1).max(1024),
  sourceSha256: shaSchema,
  mime: _enum(["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain", "text/html"]),
  sourceIdentity: strictObject({ device: string().regex(/^\d+$/), inode: string().regex(/^\d+$/), mtimeNs: string().regex(/^\d+$/), ctimeNs: string().regex(/^\d+$/) })
});
strictObject({
  schemaVersion: literal(1),
  workspaceId: uuidSchema,
  batchId: uuidSchema,
  sequence: number().int().min(1).max(importLimits.batches),
  importedAt: datetime(),
  appVersion: string().regex(/^\d+\.\d+\.\d+$/),
  files: array(sourceRecordSchema).max(importLimits.batchFiles),
  rejected: array(rejectionSchema).max(importLimits.batchFiles)
});
function unicodeCodePoints(text) {
  if (typeof text !== "string") throw new TypeError("Text must contain Unicode scalar values");
  const points = Array.from(text);
  for (const point of points) {
    const value = point.codePointAt(0);
    if (value >= 55296 && value <= 57343) throw new TypeError("Text must contain Unicode scalar values");
  }
  return points;
}
function unicodeCodePointLength(text) {
  if (typeof text !== "string") throw new TypeError("Text must contain Unicode scalar values");
  let length = 0;
  for (const point of text) {
    const value = point.codePointAt(0);
    if (value >= 55296 && value <= 57343) throw new TypeError("Text must contain Unicode scalar values");
    length += 1;
  }
  return length;
}
function unicodeScalarTextSchema(min, max) {
  return string().refine((text) => {
    if (text.length > max * 2) return false;
    try {
      const length = unicodeCodePointLength(text);
      return length >= min && length <= max;
    } catch {
      return false;
    }
  }, { message: "Text must contain Unicode scalar values within its length limits", abort: true }).meta({ minLength: min, maxLength: max });
}
const SENSITIVE_POLICY_VERSION = "sensitive-policy-v2";
const SENSITIVE_RULE_SET_VERSION = "sensitive-rules-v4";
const SENSITIVE_FOLDING_VERSION = "sensitive-folding-v1";
const SENSITIVE_UNVERIFIED_SUFFIX = "-unverified";
const sensitiveCategoryIdSchema = _enum([
  "id_card",
  "credit_code",
  "bank_card",
  "plate",
  "phone",
  "email",
  "name",
  "organization",
  "court",
  "case_number",
  "address",
  "account"
]);
const sensitiveCategorySchema = strictObject({
  id: sensitiveCategoryIdSchema,
  label: string().min(1).max(32),
  tokenLabel: string().min(1).max(32),
  priority: number().int().min(1).max(1e3),
  implemented: literal(true),
  description: string().min(1).max(200)
});
const sensitiveCategoryCatalogSchema = strictObject({
  schemaVersion: literal(1),
  policyVersion: literal(SENSITIVE_POLICY_VERSION),
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  categories: array(sensitiveCategorySchema).min(1).max(64)
}).superRefine((catalog, ctx) => {
  const priorities = catalog.categories.map((entry) => entry.priority);
  if (new Set(priorities).size !== priorities.length) ctx.addIssue({ code: "custom", message: "Duplicate category priority" });
  if (priorities.join() !== [...priorities].sort((a, b) => a - b).join()) ctx.addIssue({ code: "custom", message: "Catalogue is not in priority order" });
  const ids = catalog.categories.map((entry) => entry.id);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "Duplicate category id" });
  if (ids.join() !== sensitiveCategoryIdSchema.options.join())
    ctx.addIssue({ code: "custom", message: "Catalogue is not the declared category list in order" });
});
const sensitivePolicySchema = strictObject({
  policyVersion: literal(SENSITIVE_POLICY_VERSION),
  enabled: array(sensitiveCategoryIdSchema).min(1).max(sensitiveCategoryIdSchema.options.length)
}).superRefine((policy, ctx) => {
  if (new Set(policy.enabled).size !== policy.enabled.length)
    ctx.addIssue({ code: "custom", message: "Category selected twice" });
});
const sensitivePolicyMessages = Object.freeze({
  SENSITIVE_POLICY_INVALID: "脱敏类别设置无效，未开始扫描。",
  SENSITIVE_POLICY_EMPTY: "至少需要选择一个脱敏类别。",
  SENSITIVE_CATEGORY_UNKNOWN: "选择中包含未知的脱敏类别。",
  SENSITIVE_CATEGORY_NOT_IMPLEMENTED: "该脱敏类别尚未实现，启用它会得到一份未扫描过该类别的结果，因此不允许启用。"
});
const sensitivePolicyCodeSchema = _enum(Object.keys(sensitivePolicyMessages));
const sensitiveScanCodeSchema = _enum(["SENSITIVE_TEXT_INVALID", "SENSITIVE_SCAN_LIMIT_EXCEEDED"]);
const sensitiveEvidenceStateSchema = _enum(["valid", "failed", "not-applicable"]);
const sensitiveContextStateSchema = _enum(["confirmed", "none", "vetoed"]);
const sensitiveFoldStateSchema = _enum(["none", "space", "newline", "ocr", "traditional"]);
const SENSITIVE_FOLD_STATES = ["none", "space", "newline", "ocr", "traditional"];
const SENSITIVE_EVIDENCE_KEYS = ["checksum", "date", "plan", "lexicon", "structure", "context", "fold"];
const SENSITIVE_EVIDENCE_STATES = ["valid", "failed", "not-applicable"];
const SENSITIVE_CONTEXT_STATES = ["confirmed", "none", "vetoed"];
const sensitiveEvidenceSchema = strictObject({
  checksum: sensitiveEvidenceStateSchema,
  date: sensitiveEvidenceStateSchema,
  plan: sensitiveEvidenceStateSchema,
  lexicon: sensitiveEvidenceStateSchema,
  structure: sensitiveEvidenceStateSchema,
  context: sensitiveContextStateSchema,
  fold: sensitiveFoldStateSchema
});
const sensitiveRuleVariantSchema = strictObject({
  categoryId: sensitiveCategoryIdSchema,
  variant: string().min(1).max(32).regex(/^[a-z0-9-]+$/),
  confidencePermille: number().int().min(1).max(1e3),
  verified: boolean()
}).superRefine((entry, ctx) => {
  if (entry.variant.endsWith(SENSITIVE_UNVERIFIED_SUFFIX) === entry.verified)
    ctx.addIssue({ code: "custom", message: "Variant name disagrees with its verified flag" });
});
strictObject({
  schemaVersion: literal(1),
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  variants: array(sensitiveRuleVariantSchema).min(1).max(64),
  // Constrained to the contract's own vocabulary, so the table cannot promise an
  // evidence key, an evidence state or a context state the receipt schema would
  // then reject.
  evidence: array(_enum(SENSITIVE_EVIDENCE_KEYS)).min(1).max(16),
  evidenceStates: array(sensitiveEvidenceStateSchema).min(1).max(16),
  contextStates: array(sensitiveContextStateSchema).min(1).max(16),
  foldStates: array(sensitiveFoldStateSchema).min(1).max(16)
}).superRefine((table, ctx) => {
  const keys = table.variants.map((entry) => `${entry.categoryId}:${entry.variant}`);
  if (new Set(keys).size !== keys.length) ctx.addIssue({ code: "custom", message: "Duplicate rule variant" });
  for (const categoryId of sensitiveCategoryIdSchema.options)
    if (!table.variants.some((entry) => entry.categoryId === categoryId && entry.verified))
      ctx.addIssue({ code: "custom", message: `No verified variant for ${categoryId}` });
  if (SENSITIVE_EVIDENCE_KEYS.some((key) => !table.evidence.includes(key)))
    ctx.addIssue({ code: "custom", message: "The evidence vocabulary omits a checked property" });
  if (SENSITIVE_EVIDENCE_STATES.some((state) => !table.evidenceStates.includes(state)))
    ctx.addIssue({ code: "custom", message: "The evidence states omit a state" });
  if (SENSITIVE_CONTEXT_STATES.some((state) => !table.contextStates.includes(state)))
    ctx.addIssue({ code: "custom", message: "The context states omit a state" });
  if (SENSITIVE_FOLD_STATES.some((state) => !table.foldStates.includes(state)))
    ctx.addIssue({ code: "custom", message: "The fold states omit a state" });
});
({
  // Sorted, because the Python side serialises these tuples with `sorted()`; the
  // three-way check compares them as sets and the pin stores them in that order.
  // Derived rather than retyped so the table cannot drift from the vocabulary.
  evidence: [...SENSITIVE_EVIDENCE_KEYS].sort()
});
function findingChecks(finding, ctx) {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (finding.end - finding.start !== finding.length) invalid("Finding positions disagree with its text");
  if (unicodeCodePointLength(finding.text) !== finding.length) invalid("Finding positions disagree with its text");
  const checked = ["checksum", "date", "plan"];
  if (finding.verified !== checked.every((key) => finding.evidence[key] !== "failed"))
    invalid("verified disagrees with the evidence");
  if (finding.variant.endsWith(SENSITIVE_UNVERIFIED_SUFFIX) === finding.verified)
    invalid("variant name disagrees with verified");
  if (finding.evidence.context === "vetoed") invalid("a vetoed candidate must not be reported");
}
const sensitiveFindingSchema = strictObject({
  categoryId: sensitiveCategoryIdSchema,
  ruleId: string().min(3).max(64).regex(/^[a-z_]+:[a-z0-9-]+$/),
  variant: string().min(1).max(32),
  // Code-point offsets, not UTF-16 units.  The Python engine owns the
  // numbering; a renderer that indexes a JavaScript string directly must
  // convert, and the conversion is asserted by the engine's own test.
  start: number().int().min(0).max(1e6),
  end: number().int().min(1).max(1e6),
  length: number().int().min(1).max(1e6),
  text: unicodeScalarTextSchema(1, 1e6),
  contextBefore: unicodeScalarTextSchema(0, 24),
  contextAfter: unicodeScalarTextSchema(0, 24),
  suggestedToken: string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/),
  confidencePermille: number().int().min(1).max(1e3),
  evidence: sensitiveEvidenceSchema,
  verified: boolean()
}).superRefine(findingChecks);
const sensitiveScanStatsSchema = strictObject({
  findingCount: number().int().min(0).max(5e3),
  verifiedCount: number().int().min(0).max(5e3),
  unverifiedCount: number().int().min(0).max(5e3),
  supersededCount: number().int().min(0).max(1e5),
  supersededByCategory: partialRecord(sensitiveCategoryIdSchema, number().int().min(1).max(1e5)),
  vetoedCount: number().int().min(0).max(1e5),
  vetoedByCategory: partialRecord(sensitiveCategoryIdSchema, number().int().min(1).max(1e5)),
  // T05.6.  A candidate that lost a claim is either nested inside the finding
  // that claimed it or merely overlapping its start, and the nested ones are
  // listed so a reader can see what covered what.  `nestedCandidates` is
  // capped, which is what `nestedTruncated` exists to say.
  nestedCount: number().int().min(0).max(5e3),
  nestedTruncated: boolean(),
  overlapCount: number().int().min(0).max(1e5),
  nestedCandidates: array(strictObject({
    categoryId: sensitiveCategoryIdSchema,
    start: number().int().min(0).max(1e6),
    end: number().int().min(1).max(1e6),
    claimedByCategoryId: sensitiveCategoryIdSchema
  })).max(5e3),
  byCategory: partialRecord(sensitiveCategoryIdSchema, number().int().min(1).max(5e3))
});
function scanTextChecks(receipt, ctx) {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (receipt.findings.length !== receipt.stats.findingCount) invalid("Finding count disagrees with the list");
  const verified = receipt.findings.filter((finding) => finding.verified).length;
  if (verified !== receipt.stats.verifiedCount) invalid("Verified count disagrees with the list");
  if (receipt.findings.length - verified !== receipt.stats.unverifiedCount)
    invalid("Unverified count disagrees with the list");
  if (receipt.stats.vetoedCount < Object.values(receipt.stats.vetoedByCategory).reduce((sum, count2) => sum + count2, 0))
    invalid("Per-category veto counts exceed the total");
  if (receipt.stats.nestedCount !== receipt.stats.nestedCandidates.length)
    invalid("Nested count disagrees with the list");
  if (!receipt.stats.nestedTruncated && receipt.stats.supersededCount !== receipt.stats.nestedCount + receipt.stats.overlapCount)
    invalid("Superseded candidates are neither nested nor overlapping");
  for (const nested of receipt.stats.nestedCandidates) {
    if (nested.end > receipt.textLength) {
      invalid("A nested candidate lies outside the scanned text");
      break;
    }
    if (!receipt.findings.some((finding) => finding.start <= nested.start && nested.end <= finding.end)) {
      invalid("A nested candidate is not inside any reported finding");
      break;
    }
  }
  let cursor = -1;
  for (const finding of receipt.findings) {
    if (finding.start <= cursor) {
      invalid("Findings overlap or are out of order");
      break;
    }
    if (finding.end > receipt.textLength) {
      invalid("Finding lies outside the scanned text");
      break;
    }
    cursor = finding.end;
  }
  const counted = {};
  for (const finding of receipt.findings) counted[finding.categoryId] = (counted[finding.categoryId] ?? 0) + 1;
  const reported = receipt.stats.byCategory;
  const keys = [.../* @__PURE__ */ new Set([...Object.keys(counted), ...Object.keys(reported)])].sort();
  if (keys.some((key) => counted[key] !== (reported[key] ?? 0))) invalid("Per-category counts disagree with the list");
}
function scanCategorySplitChecks(receipt, ctx) {
  const all = [...receipt.enabled, ...receipt.disabled];
  if (new Set(all).size !== all.length) ctx.addIssue({ code: "custom", message: "A category is both enabled and disabled" });
  if (all.length !== sensitiveCategoryIdSchema.options.length)
    ctx.addIssue({ code: "custom", message: "Every category must be enabled or disabled" });
}
strictObject({
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  policyVersion: literal(SENSITIVE_POLICY_VERSION),
  foldingVersion: literal(SENSITIVE_FOLDING_VERSION),
  textLength: number().int().min(0).max(1e6),
  enabled: array(sensitiveCategoryIdSchema).min(1),
  disabled: array(sensitiveCategoryIdSchema),
  findings: array(sensitiveFindingSchema).max(5e3),
  stats: sensitiveScanStatsSchema
}).superRefine((receipt, ctx) => {
  scanTextChecks(receipt, ctx);
  scanCategorySplitChecks(receipt, ctx);
});
const caseScanDocumentReceiptSchema = strictObject({
  documentId: string().min(1).max(64),
  textLength: number().int().min(0).max(1e6),
  textSha256: string().regex(/^[0-9a-f]{64}$/),
  findings: array(sensitiveFindingSchema).max(5e3),
  stats: sensitiveScanStatsSchema
}).superRefine(scanTextChecks);
const caseScanReceiptFields = {
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  policyVersion: literal(SENSITIVE_POLICY_VERSION),
  foldingVersion: literal(SENSITIVE_FOLDING_VERSION),
  enabled: array(sensitiveCategoryIdSchema).min(1),
  disabled: array(sensitiveCategoryIdSchema),
  documents: array(caseScanDocumentReceiptSchema).min(1)
};
const caseScanReceiptSchema = strictObject(caseScanReceiptFields).superRefine(scanCategorySplitChecks);
const sensitiveCategoryCatalog = {
  categories: [
    {
      id: "id_card",
      label: "身份证号",
      tokenLabel: "身份证",
      priority: 10,
      implemented: true,
      description: "居民身份证号码：18 位（末位可为 X）或 15 位旧证号，校验行政区划码、出生日期与 ISO 7064 MOD 11-2 校验位"
    },
    {
      id: "credit_code",
      label: "统一社会信用代码",
      tokenLabel: "信用代码",
      priority: 20,
      implemented: true,
      description: "18 位统一社会信用代码（GB 32100-2015 字符集），校验 MOD 31-2 校验位"
    },
    {
      id: "bank_card",
      label: "银行卡号",
      tokenLabel: "银行卡",
      priority: 30,
      implemented: true,
      description: "银行卡号：15–19 位，可含每 4 位一个空格或连字符，校验 Luhn 校验位"
    },
    {
      id: "plate",
      label: "车牌号",
      tokenLabel: "车牌",
      priority: 40,
      implemented: true,
      description: "车牌号码：普通、新能源与使领馆号牌，校验省份字与号牌字母表"
    },
    {
      id: "phone",
      label: "电话",
      tokenLabel: "电话",
      priority: 50,
      implemented: true,
      description: "电话号码：手机号（含 +86）与固定电话（含区号和分机），校验区号结构与本地号长度"
    },
    {
      id: "email",
      label: "电子邮箱",
      tokenLabel: "邮箱",
      priority: 60,
      implemented: true,
      description: "电子邮件地址，校验本地部分、域名与顶级域结构"
    },
    {
      id: "name",
      label: "姓名",
      tokenLabel: "姓名",
      priority: 70,
      implemented: true,
      description: "自然人姓名：姓氏词表＋称谓标签＋非姓名用字边界；无称谓的姓氏开头词组不报告，已写「某」的姓名不重复脱敏"
    },
    {
      id: "organization",
      label: "企业名称",
      tokenLabel: "企业",
      priority: 80,
      implemented: true,
      description: "企业与社会组织名称：须有字号与组织形式后缀（公司、事务所、合伙企业、协会等）；无字号的国家机关名称不在本类"
    },
    {
      id: "court",
      label: "法院名称",
      tokenLabel: "法院",
      priority: 90,
      implemented: true,
      description: "人民法院与专门法院名称：须有法院后缀与层级、行政区划或专门化限定语"
    },
    {
      id: "case_number",
      label: "案号",
      tokenLabel: "案号",
      priority: 100,
      implemented: true,
      description: "法院案号：（年度）＋法院代字＋案件类型代字＋编号＋号，校验年份窗口与案件类型代字表"
    },
    {
      id: "address",
      label: "地址",
      tokenLabel: "地址",
      priority: 110,
      implemented: true,
      description: "住所地、经常居住地等地址：须两级以上行政区划，或一级行政区划加道路／村组／门牌，或道路加门牌"
    },
    {
      id: "account",
      label: "银行账户",
      tokenLabel: "账户",
      priority: 120,
      implemented: true,
      description: "银行账户及其他支付账号：8–32 位数字（可分组），须有账号类标签；补上裸数字串且非 Luhn 时银行卡类别丢弃的那一档"
    }
  ]
};
const SENSITIVE_RESOLUTION_VERSION = "sensitive-resolution-v1";
const SENSITIVE_NORMALIZATION_VERSION = "resolution-normalization-v1";
const SENSITIVE_RESOLUTION_SEGMENT_BREAKS = ["。", "！", "？", "；", "\n", "\r"];
const SENSITIVE_RESOLUTION_ANCHOR_MAX_GAP = 40;
const SENSITIVE_IDENTITY_CATEGORY_IDS = [
  "id_card",
  "credit_code",
  "bank_card",
  "plate",
  "phone",
  "email",
  "organization",
  "court",
  "case_number",
  "address",
  "account"
];
const SENSITIVE_AMBIGUOUS_CATEGORY_IDS = ["name"];
const SENSITIVE_ANCHOR_CATEGORY_IDS = ["id_card"];
const identityCategories = new Set(SENSITIVE_IDENTITY_CATEGORY_IDS);
const ambiguousCategories = new Set(SENSITIVE_AMBIGUOUS_CATEGORY_IDS);
if ([...identityCategories, ...ambiguousCategories].sort().join() !== [...sensitiveCategoryIdSchema.options].sort().join() || SENSITIVE_IDENTITY_CATEGORY_IDS.some((id) => ambiguousCategories.has(id)) || SENSITIVE_ANCHOR_CATEGORY_IDS.some((id) => !identityCategories.has(id)))
  throw new Error("SENSITIVE_RESOLUTION_CATEGORY_MISMATCH");
const sensitiveResolutionBasisSchema = _enum(["identity", "surface", "anchor", "decision"]);
const sensitiveResolutionOutcomeSchema = _enum(["identity", "single", "split", "conflict"]);
const sensitiveConflictKindSchema = _enum(["ambiguous-name"]);
const sensitiveDecisionKindSchema = _enum(["partition"]);
const sensitiveResolutionMessages = Object.freeze({
  SENSITIVE_RESOLUTION_INPUT_INVALID: "案件材料无效（文书编号重复、键集合不符或正文不是文本），未开始跨文件解析。",
  SENSITIVE_RESOLUTION_LIMIT_EXCEEDED: "案件规模超出上限，未开始跨文件解析。",
  SENSITIVE_RESOLUTION_DECISION_INVALID: "律师决定无效：只接受按类别分组的分组决定，且同一类别只能有一份完整重述。",
  SENSITIVE_RESOLUTION_DECISION_UNKNOWN: "律师决定引用了本次案件里不存在的发现。",
  SENSITIVE_RESOLUTION_DECISION_CONFLICT: "同一类别收到了两份决定，无法确定以哪一份为准。",
  SENSITIVE_RESOLUTION_INCOMPLETE: "案件存在尚未由律师决定的同名冲突，不能输出代称。"
});
const sensitiveResolutionCodeSchema = _enum(Object.keys(sensitiveResolutionMessages));
const sensitiveMentionIdPattern = /^[A-Za-z0-9_-]+:\d+$/;
const sensitiveEntityIdPattern = /^[a-z_]+-\d{1,6}$/;
const sensitiveTokenPattern = /^【[^【】\n]{1,20}\d{1,6}】$/;
const sensitiveMentionIdSchema = string().min(3).max(80).regex(sensitiveMentionIdPattern);
const sensitiveEntityIdSchema = string().min(3).max(64).regex(sensitiveEntityIdPattern);
const sensitiveResolutionDecisionSchema = strictObject({
  kind: sensitiveDecisionKindSchema,
  clusters: array(array(sensitiveMentionIdSchema).min(1).max(5e3)).min(1).max(512)
}).superRefine((decision, ctx) => {
  const listed = decision.clusters.flat();
  if (new Set(listed).size !== listed.length)
    ctx.addIssue({ code: "custom", message: "A mention is placed in two groups" });
});
const sensitiveResolvedFindingSchema = strictObject({
  ...sensitiveFindingSchema.shape,
  mentionId: sensitiveMentionIdSchema,
  entityId: sensitiveEntityIdSchema.nullable(),
  // Either a case-wide token or nothing.  The scanner's per-document token is
  // deliberately *not* a fallback: it numbers by position inside one document, so
  // two documents would print the same token for two different people.
  suggestedToken: string().min(3).max(40).regex(sensitiveTokenPattern).nullable()
}).superRefine(findingChecks).superRefine((finding, ctx) => {
  if (finding.entityId === null !== (finding.suggestedToken === null))
    ctx.addIssue({ code: "custom", message: "An entity id and a token must be present or absent together" });
});
const sensitiveResolutionEntitySchema = strictObject({
  entityId: sensitiveEntityIdSchema,
  categoryId: sensitiveCategoryIdSchema,
  ordinal: number().int().min(1).max(1e4),
  token: string().min(3).max(40).regex(sensitiveTokenPattern),
  basis: sensitiveResolutionBasisSchema,
  surfaceForms: array(string().min(1).max(1e3)).min(1).max(64),
  mentionIds: array(sensitiveMentionIdSchema).min(1).max(2e4),
  documentIds: array(string().min(1).max(64)).min(1).max(64)
}).superRefine((entity, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (entity.entityId !== `${entity.categoryId}-${entity.ordinal}`) invalid("Entity id disagrees with its category and ordinal");
  if (entity.basis === "identity" !== identityCategories.has(entity.categoryId)) invalid("Basis disagrees with the category");
  if (new Set(entity.mentionIds).size !== entity.mentionIds.length) invalid("A mention appears twice in one entity");
  if (new Set(entity.documentIds).size !== entity.documentIds.length) invalid("A document appears twice in one entity");
});
const sensitiveResolutionGroupSchema = strictObject({
  groupId: string().min(3).max(64).regex(/^[a-z_]+#\d+$/),
  categoryId: sensitiveCategoryIdSchema,
  outcome: sensitiveResolutionOutcomeSchema,
  mentionIds: array(sensitiveMentionIdSchema).min(1).max(2e4),
  entityIds: array(sensitiveEntityIdSchema).max(2e4),
  unresolvedMentionIds: array(sensitiveMentionIdSchema).max(2e4)
}).superRefine((group, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (group.outcome === "conflict" !== group.unresolvedMentionIds.length > 0)
    invalid("Outcome disagrees with the unresolved mentions");
  if (group.outcome === "single" && group.entityIds.length !== 1) invalid("A single group must carry exactly one entity");
  if (group.outcome === "identity" && group.entityIds.length !== 1) invalid("An identity group must carry exactly one entity");
  if (group.outcome === "split" && group.entityIds.length < 2) invalid("A split group must carry at least two entities");
});
const sensitiveResolutionConflictSchema = strictObject({
  conflictId: string().min(2).max(32).regex(/^c\d+$/),
  kind: sensitiveConflictKindSchema,
  categoryId: sensitiveCategoryIdSchema,
  mentionIds: array(sensitiveMentionIdSchema).min(1).max(2e4),
  candidateGroups: array(array(sensitiveMentionIdSchema).min(1).max(2e4)).min(2).max(2e4),
  reason: string().min(1).max(500)
}).superRefine((conflict, ctx) => {
  if (!ambiguousCategories.has(conflict.categoryId))
    ctx.addIssue({ code: "custom", message: "Only an ambiguous category can conflict" });
  if (new Set(conflict.mentionIds).size !== conflict.mentionIds.length)
    ctx.addIssue({ code: "custom", message: "A conflicting mention is listed twice" });
});
const sensitiveResolutionDocumentSchema = strictObject({
  textSha256: string().regex(/^[a-f0-9]{64}$/),
  documentId: string().min(1).max(64),
  textLength: number().int().min(0).max(1e6),
  findings: array(sensitiveResolvedFindingSchema).max(5e3)
}).superRefine((document, ctx) => {
  let cursor = -1;
  for (const finding of document.findings) {
    if (finding.start <= cursor) {
      ctx.addIssue({ code: "custom", message: "Findings overlap or are out of order" });
      break;
    }
    if (finding.end > document.textLength) {
      ctx.addIssue({ code: "custom", message: "Finding lies outside the scanned text" });
      break;
    }
    cursor = finding.end;
  }
});
const sensitiveResolutionDecisionEchoSchema = strictObject({
  kind: sensitiveDecisionKindSchema,
  categoryId: sensitiveCategoryIdSchema,
  mentionIds: array(sensitiveMentionIdSchema).min(1).max(2e4)
});
const sensitiveResolutionReceiptSchema = strictObject({
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  normalizationVersion: literal(SENSITIVE_NORMALIZATION_VERSION),
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  policyVersion: literal(SENSITIVE_POLICY_VERSION),
  enabled: array(sensitiveCategoryIdSchema).min(1),
  documents: array(sensitiveResolutionDocumentSchema).min(1).max(64),
  groups: array(sensitiveResolutionGroupSchema).min(1).max(2e4),
  entities: array(sensitiveResolutionEntitySchema).max(2e4),
  conflicts: array(sensitiveResolutionConflictSchema).max(2e4),
  decisions: array(sensitiveResolutionDecisionEchoSchema).max(12),
  resolved: boolean(),
  stats: strictObject({
    documentCount: number().int().min(1).max(64),
    mentionCount: number().int().min(0).max(2e4),
    entityCount: number().int().min(0).max(2e4),
    conflictCount: number().int().min(0).max(2e4),
    unresolvedMentionCount: number().int().min(0).max(2e4),
    unifiedEntityCount: number().int().min(0).max(2e4),
    decisionCount: number().int().min(0).max(12),
    byCategory: partialRecord(sensitiveCategoryIdSchema, number().int().min(1).max(2e4)),
    mentionsByCategory: partialRecord(sensitiveCategoryIdSchema, number().int().min(1).max(2e4)),
    basisCounts: partialRecord(sensitiveResolutionBasisSchema, number().int().min(1).max(2e4))
  })
}).superRefine((receipt, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const findings = receipt.documents.flatMap((document) => document.findings);
  if (receipt.resolved !== (receipt.conflicts.length === 0)) invalid("resolved disagrees with the conflict list");
  if (new Set(receipt.documents.map((document) => document.documentId)).size !== receipt.documents.length)
    invalid("Two documents share one id");
  if (new Set(findings.map((finding) => finding.mentionId)).size !== findings.length) invalid("Two findings share one mention id");
  const placed = receipt.entities.flatMap((entity) => entity.mentionIds);
  const open2 = receipt.conflicts.flatMap((conflict) => conflict.mentionIds);
  if (new Set(placed).size !== placed.length) invalid("A mention belongs to two entities");
  if (new Set(open2).size !== open2.length) invalid("A mention is left open twice");
  if (placed.length + open2.length !== findings.length) invalid("Mentions are neither placed nor left open");
  const owned = new Map(receipt.entities.flatMap((entity) => entity.mentionIds.map((id) => [id, entity])));
  for (const finding of findings) {
    const entity = owned.get(finding.mentionId);
    if (entity === void 0 !== (finding.entityId === null)) invalid("A finding and its entity disagree about whether it was placed");
    else if (entity !== void 0 && (finding.entityId !== entity.entityId || finding.suggestedToken !== entity.token))
      invalid("A finding names an entity or token that does not own it");
  }
  const tokens = receipt.entities.map((entity) => entity.token);
  if (new Set(tokens).size !== tokens.length) invalid("Two entities share one token");
  const labels = new Map(sensitiveCategoryCatalog.categories.map((entry) => [entry.id, entry.tokenLabel]));
  const ordinals = /* @__PURE__ */ new Map();
  for (const entity of receipt.entities) {
    if (entity.token !== `【${labels.get(entity.categoryId)}${entity.ordinal}】`) invalid("A token disagrees with its entity ordinal");
    if (!receipt.enabled.includes(entity.categoryId)) invalid("An entity was reported for a category that was not enabled");
    const seen = (ordinals.get(entity.categoryId) ?? 0) + 1;
    if (entity.ordinal !== seen) invalid("Entity ordinals are not 1..n in order");
    ordinals.set(entity.categoryId, seen);
  }
  const grouped = receipt.groups.flatMap((group) => group.mentionIds);
  if (new Set(grouped).size !== grouped.length) invalid("A mention appears in two groups");
  if (grouped.length !== findings.length) invalid("Groups do not account for every mention");
  const openGroups = receipt.groups.filter((group) => group.outcome === "conflict");
  if (openGroups.length !== receipt.conflicts.length) invalid("The conflict list and the open groups disagree");
  const sets = openGroups.map((group) => [...group.unresolvedMentionIds].sort().join());
  for (const conflict of receipt.conflicts)
    if (!sets.includes([...conflict.mentionIds].sort().join())) invalid("A conflict does not restate an open group");
  for (const decision of receipt.decisions)
    if (!ambiguousCategories.has(decision.categoryId)) invalid("A decision was recorded for an identity category");
  if (new Set(receipt.decisions.map((decision) => decision.categoryId)).size !== receipt.decisions.length)
    invalid("Two decisions were recorded for one category");
  const stats = receipt.stats;
  if (stats.documentCount !== receipt.documents.length) invalid("Document count disagrees with the list");
  if (stats.mentionCount !== findings.length) invalid("Mention count disagrees with the findings");
  if (stats.entityCount !== receipt.entities.length) invalid("Entity count disagrees with the list");
  if (stats.conflictCount !== receipt.conflicts.length) invalid("Conflict count disagrees with the list");
  if (stats.unresolvedMentionCount !== open2.length) invalid("Unresolved count disagrees with the open mentions");
  if (stats.unifiedEntityCount !== receipt.entities.filter((entity) => entity.documentIds.length > 1).length)
    invalid("Unified count disagrees with the entities spanning documents");
  if (stats.decisionCount !== receipt.decisions.length) invalid("Decision count disagrees with the list");
  const agrees = (tally2, reported) => [.../* @__PURE__ */ new Set([...Object.keys(tally2), ...Object.keys(reported)])].every((key) => (tally2[key] ?? 0) === (reported[key] ?? 0));
  const tally = (pick2) => {
    const counted = {};
    for (const entity of receipt.entities) counted[pick2(entity)] = (counted[pick2(entity)] ?? 0) + 1;
    return counted;
  };
  if (!agrees(tally((entity) => entity.categoryId), stats.byCategory))
    invalid("Per-category entity counts disagree with the list");
  const mentionTally = {};
  for (const finding of findings) mentionTally[finding.categoryId] = (mentionTally[finding.categoryId] ?? 0) + 1;
  if (!agrees(mentionTally, stats.mentionsByCategory)) invalid("Per-category mention counts disagree with the findings");
  if (!agrees(tally((entity) => entity.basis), stats.basisCounts)) invalid("Basis counts disagree with the list");
});
strictObject({
  schemaVersion: literal(1),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  normalizationVersion: literal(SENSITIVE_NORMALIZATION_VERSION),
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  identityCategoryIds: array(sensitiveCategoryIdSchema).min(1),
  ambiguousCategoryIds: array(sensitiveCategoryIdSchema).min(1),
  anchorCategoryIds: array(sensitiveCategoryIdSchema).min(1),
  bases: array(sensitiveResolutionBasisSchema).min(1),
  outcomes: array(sensitiveResolutionOutcomeSchema).min(1),
  conflictKinds: array(sensitiveConflictKindSchema).min(1),
  decisionKinds: array(sensitiveDecisionKindSchema).min(1),
  anchorMaxGap: number().int().min(1).max(1e4),
  segmentBreaks: array(string().min(1).max(2)).min(1),
  codes: array(sensitiveResolutionCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => [...left].sort().join() === [...right].sort().join();
  if (!same(contract.identityCategoryIds, SENSITIVE_IDENTITY_CATEGORY_IDS))
    invalid("The pin disagrees with the declared value-identified categories");
  if (!same(contract.ambiguousCategoryIds, SENSITIVE_AMBIGUOUS_CATEGORY_IDS))
    invalid("The pin disagrees with the declared ambiguous categories");
  if (!same(contract.anchorCategoryIds, SENSITIVE_ANCHOR_CATEGORY_IDS))
    invalid("The pin disagrees with the declared anchor categories");
  if (!same(contract.bases, sensitiveResolutionBasisSchema.options)) invalid("The pin omits a basis");
  if (!same(contract.outcomes, sensitiveResolutionOutcomeSchema.options)) invalid("The pin omits an outcome");
  if (!same(contract.conflictKinds, sensitiveConflictKindSchema.options)) invalid("The pin omits a conflict kind");
  if (!same(contract.decisionKinds, sensitiveDecisionKindSchema.options)) invalid("The pin omits a decision kind");
  if (!same(contract.codes, sensitiveResolutionCodeSchema.options)) invalid("The pin omits a refusal code");
  if (!same(contract.segmentBreaks, SENSITIVE_RESOLUTION_SEGMENT_BREAKS)) invalid("The pin omits a sentence break");
  if (contract.anchorMaxGap !== SENSITIVE_RESOLUTION_ANCHOR_MAX_GAP) invalid("The pin disagrees about the anchor window");
});
({
  identityCategoryIds: [...SENSITIVE_IDENTITY_CATEGORY_IDS],
  ambiguousCategoryIds: [...SENSITIVE_AMBIGUOUS_CATEGORY_IDS],
  anchorCategoryIds: [...SENSITIVE_ANCHOR_CATEGORY_IDS],
  bases: [...sensitiveResolutionBasisSchema.options].sort(),
  outcomes: [...sensitiveResolutionOutcomeSchema.options].sort(),
  conflictKinds: [...sensitiveConflictKindSchema.options],
  decisionKinds: [...sensitiveDecisionKindSchema.options],
  segmentBreaks: [...SENSITIVE_RESOLUTION_SEGMENT_BREAKS]
});
const SENSITIVE_VAULT_VERSION = "sensitive-vault-v1";
const SENSITIVE_VAULT_KDF_VERSION = "vault-kdf-v1";
const SENSITIVE_VAULT_CIPHER_VERSION = "vault-cipher-v1";
const SENSITIVE_VAULT_SALT_BYTES = 16;
const SENSITIVE_VAULT_NONCE_BYTES = 12;
const SENSITIVE_VAULT_TAG_BYTES = 16;
const SENSITIVE_VAULT_KEY_BYTES = 32;
const SENSITIVE_VAULT_MASTER_MIN_BYTES = 32;
const SENSITIVE_VAULT_MAX_RECORDS = 2e3;
const SENSITIVE_VAULT_MAX_VALUES = 2e4;
const SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES = 4 * 1024 * 1024;
const SENSITIVE_VAULT_RECORD_KINDS = ["mapping"];
const SENSITIVE_VAULT_BASES = ["findings", "records"];
const SENSITIVE_MAPPING_SECTION = "03_实体与映射";
const SENSITIVE_PUBLISH_ROOT_NAME = "02_Agent脱敏材料";
const SENSITIVE_VAULT_SECRET_LABELS = ["master", "salt", "nonce", "key", "ciphertext", "value"];
const SENSITIVE_VAULT_ENVELOPE_FIELDS = [
  "cipherVersion",
  "ciphertext",
  "caseId",
  "kdfVersion",
  "kind",
  "nonce",
  "plaintextBytes",
  "recordCount",
  "salt",
  "tag",
  "valueCount",
  "vaultVersion"
];
const SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS = ["vaultVersion", "kind", "caseId"];
const SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR = "U+001F";
const sensitiveVaultReceiptSchema = strictObject({
  schemaVersion: literal(1),
  vaultVersion: literal(SENSITIVE_VAULT_VERSION),
  kdfVersion: literal(SENSITIVE_VAULT_KDF_VERSION),
  cipherVersion: literal(SENSITIVE_VAULT_CIPHER_VERSION),
  caseId: string().min(1).max(64).regex(/^[A-Za-z0-9_.-]{1,64}$/),
  kind: _enum(SENSITIVE_VAULT_RECORD_KINDS),
  recordCount: number().int().min(1).max(SENSITIVE_VAULT_MAX_RECORDS),
  valueCount: number().int().min(1).max(SENSITIVE_VAULT_MAX_VALUES),
  plaintextBytes: number().int().min(1).max(SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES),
  ciphertextBytes: number().int().min(0).max(SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES),
  saltBytes: literal(SENSITIVE_VAULT_SALT_BYTES),
  nonceBytes: literal(SENSITIVE_VAULT_NONCE_BYTES),
  tagBytes: literal(SENSITIVE_VAULT_TAG_BYTES),
  saltSha256: string().regex(/^[0-9a-f]{64}$/),
  nonceSha256: string().regex(/^[0-9a-f]{64}$/),
  envelopeSha256: string().regex(/^[0-9a-f]{64}$/)
}).refine(
  (receipt) => receipt.ciphertextBytes === receipt.plaintextBytes,
  { message: "密文长度必须等于明文长度：vault-cipher-v1 是流式密码，两者相差即为不可能的信封" }
);
const sensitiveVaultMessages = Object.freeze({
  SENSITIVE_VAULT_INPUT_INVALID: "映射封存输入无效（条目、类别或案件编号不符），未产生任何密文。",
  SENSITIVE_VAULT_KEY_MISSING: "缺少案件主密钥或密钥长度不足，拒绝封存或开封——不降级、不明文落盘。",
  SENSITIVE_VAULT_NONCE_REUSED: "同一案件密钥下重复使用了随机数，已拒绝：重复随机数会使 AES-GCM 失去保密性。",
  SENSITIVE_VAULT_AUTH_FAILED: "密文校验失败：密钥不对、案件不对或字节被改动，均不返回任何明文。",
  SENSITIVE_VAULT_REALM_MISMATCH: "信封不属于本案（案件编号、版本或盐不一致），拒绝开封。",
  SENSITIVE_VAULT_LIMIT_EXCEEDED: "映射规模超出上限，拒绝封存。",
  SENSITIVE_VAULT_PUBLISH_FORBIDDEN: "目标位于 Agent 发布区，拒绝写入：密封映射不得进入 Agent 可读目录。",
  SENSITIVE_VAULT_TARGET_FORBIDDEN: "目标不是内部区的「实体与映射」分节，拒绝写入。",
  SENSITIVE_VAULT_SECRET_IN_LOG: "日志记录携带了密钥材料或还原值，已整条丢弃而不是打码。"
});
const sensitiveVaultCodeSchema = _enum(Object.keys(sensitiveVaultMessages));
const sensitivePassphraseMessages = Object.freeze({
  SENSITIVE_VAULT_PASSPHRASE_INPUT_INVALID: "口令不是可派生的输入（为空、超过上限或不是字节），拒绝派生主秘密。",
  SENSITIVE_VAULT_PASSPHRASE_PARAMS_INVALID: "口令派生参数不在允许范围内，拒绝派生主秘密。",
  SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID: "本案的口令盐记录不合法（字段集、盐或盐摘要对不上），拒绝派生——不会改用默认参数继续。",
  SENSITIVE_VAULT_PASSPHRASE_RECORD_MISSING: "本案缺少口令盐记录，拒绝封存：已经封印过的案子不会另造一把盐把损坏掩盖成第一次。",
  SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED: '口令盐记录声明的派生算法不受本版本支持，拒绝派生（这是"该升级"，不是"文件坏了"）。',
  SENSITIVE_VAULT_PASSPHRASE_SALT_REUSED: "口令盐与信封盐相同，域分离被破坏，拒绝派生。"
});
_enum(Object.keys(sensitivePassphraseMessages));
strictObject({
  schemaVersion: literal(1),
  vaultVersion: literal(SENSITIVE_VAULT_VERSION),
  kdfVersion: literal(SENSITIVE_VAULT_KDF_VERSION),
  cipherVersion: literal(SENSITIVE_VAULT_CIPHER_VERSION),
  kdf: literal("HKDF-SHA256"),
  cipher: literal("AES-256-GCM"),
  saltBytes: literal(SENSITIVE_VAULT_SALT_BYTES),
  nonceBytes: literal(SENSITIVE_VAULT_NONCE_BYTES),
  tagBytes: literal(SENSITIVE_VAULT_TAG_BYTES),
  keyBytes: literal(SENSITIVE_VAULT_KEY_BYTES),
  masterMinBytes: literal(SENSITIVE_VAULT_MASTER_MIN_BYTES),
  recordKinds: array(_enum(SENSITIVE_VAULT_RECORD_KINDS)).min(1),
  bases: array(_enum(SENSITIVE_VAULT_BASES)).min(1),
  categoryIds: array(sensitiveCategoryIdSchema).min(1),
  maxRecords: literal(SENSITIVE_VAULT_MAX_RECORDS),
  maxValues: literal(SENSITIVE_VAULT_MAX_VALUES),
  maxPlaintextBytes: literal(SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES),
  mappingSection: literal(SENSITIVE_MAPPING_SECTION),
  publishRootName: literal(SENSITIVE_PUBLISH_ROOT_NAME),
  secretLabels: array(_enum(SENSITIVE_VAULT_SECRET_LABELS)).min(1),
  envelopeFields: array(string().min(1)).min(1),
  associatedDataParts: array(_enum(SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS)).min(1),
  associatedDataSeparator: literal(SENSITIVE_VAULT_ASSOCIATED_DATA_SEPARATOR),
  codes: array(sensitiveVaultCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => [...left].sort().join() === [...right].sort().join();
  if (!same(contract.recordKinds, SENSITIVE_VAULT_RECORD_KINDS)) invalid("The pin disagrees about the record kinds");
  if (!same(contract.bases, SENSITIVE_VAULT_BASES)) invalid("The pin disagrees about the vault bases");
  if (!same(contract.categoryIds, sensitiveCategoryIdSchema.options)) invalid("The pin omits a category");
  if (!same(contract.secretLabels, SENSITIVE_VAULT_SECRET_LABELS)) invalid("The pin omits a secret label");
  if (!same(contract.envelopeFields, SENSITIVE_VAULT_ENVELOPE_FIELDS)) invalid("The pin disagrees about the envelope fields");
  if (!same(contract.associatedDataParts, SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS)) invalid("The pin disagrees about the associated data");
  if (!same(contract.codes, sensitiveVaultCodeSchema.options)) invalid("The pin omits a refusal code");
});
({
  recordKinds: [...SENSITIVE_VAULT_RECORD_KINDS],
  bases: [...SENSITIVE_VAULT_BASES],
  categoryIds: [...sensitiveCategoryIdSchema.options],
  secretLabels: [...SENSITIVE_VAULT_SECRET_LABELS],
  envelopeFields: [...SENSITIVE_VAULT_ENVELOPE_FIELDS],
  associatedDataParts: [...SENSITIVE_VAULT_ASSOCIATED_DATA_PARTS]
});
const SENSITIVE_INTEGRITY_VERSION = "sensitive-integrity-v1";
const SENSITIVE_TOKEN_UNIQUENESS_VERSION = "token-uniqueness-v1";
const SENSITIVE_ENVELOPE_INTEGRITY_VERSION = "envelope-integrity-v1";
const SENSITIVE_CASE_BINDING_VERSION = "case-binding-v1";
const SENSITIVE_INTEGRITY_CLAIMS = ["tokens", "envelope", "binding"];
const SENSITIVE_INTEGRITY_TOKEN_MIN_CHARS = 3;
const SENSITIVE_INTEGRITY_TOKEN_MAX_CHARS = 40;
const sensitiveIntegrityClaimSchema = _enum(SENSITIVE_INTEGRITY_CLAIMS);
const sensitiveIntegrityMessages = Object.freeze({
  SENSITIVE_INTEGRITY_INPUT_INVALID: "完整性校验请求无效，未开始校验。",
  SENSITIVE_INTEGRITY_KEY_MISSING: "缺少案件主密钥或密钥长度不足，无法校验密文校验和——不降级为「未校验」。",
  SENSITIVE_INTEGRITY_CLAIM_UNKNOWN: "要求校验的项不属于本层能回答的三项之一。",
  SENSITIVE_INTEGRITY_ENTITY_INVALID: "实体条目或文书条目结构无效，无法判断代称唯一性。",
  SENSITIVE_INTEGRITY_TOKEN_MALFORMED: "代称形状不成立（不是「【类别N】」形式），不能写入脱敏稿。",
  SENSITIVE_INTEGRITY_TOKEN_DUPLICATE: "两个实体共用一个代称，映射无法区分该代称代表哪个值。",
  SENSITIVE_INTEGRITY_TOKEN_LABEL_MISMATCH: "代称中的字样不是它所属类别的字样，指错了对象种类。",
  SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH: "代称序号与实体序号不一致，或某类别的序号不是 1..n。",
  SENSITIVE_INTEGRITY_FINDING_UNPAIRED: "某处发现带有实体编号却没有代称（或相反），两者必须同进同出。",
  SENSITIVE_INTEGRITY_FINDING_ORPHANED: "某处发现指向实体表中不存在的实体编号。",
  SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH: "某处发现印出的代称或类别与其所属实体不一致。",
  SENSITIVE_INTEGRITY_ENVELOPE_DIGEST_MISMATCH: "信封整体与其签发时的摘要不一致。",
  SENSITIVE_INTEGRITY_BINDING_DECLARATION_DRIFT: "契约声明的关联数据组成与引擎实际使用的不一致。"
});
const sensitiveIntegrityCodeSchema = _enum(Object.keys(sensitiveIntegrityMessages));
const SENSITIVE_TOKEN_ISSUE_CODES = [
  "SENSITIVE_INTEGRITY_ENTITY_INVALID",
  "SENSITIVE_INTEGRITY_TOKEN_MALFORMED",
  "SENSITIVE_INTEGRITY_TOKEN_DUPLICATE",
  "SENSITIVE_INTEGRITY_TOKEN_LABEL_MISMATCH",
  "SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH",
  "SENSITIVE_INTEGRITY_FINDING_UNPAIRED",
  "SENSITIVE_INTEGRITY_FINDING_ORPHANED",
  "SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH"
];
const SENSITIVE_ENVELOPE_ISSUE_CODES = [
  "SENSITIVE_INTEGRITY_ENVELOPE_DIGEST_MISMATCH",
  "SENSITIVE_VAULT_AUTH_FAILED",
  "SENSITIVE_VAULT_REALM_MISMATCH",
  "SENSITIVE_VAULT_INPUT_INVALID",
  "SENSITIVE_INTEGRITY_BINDING_DECLARATION_DRIFT"
];
const SENSITIVE_INTEGRITY_ISSUE_CODES = [
  ...SENSITIVE_TOKEN_ISSUE_CODES,
  ...SENSITIVE_ENVELOPE_ISSUE_CODES
];
const sensitiveIntegrityIssueCodeSchema = union([
  sensitiveIntegrityCodeSchema,
  sensitiveVaultCodeSchema
]);
strictObject({
  schemaVersion: literal(1),
  integrityVersion: literal(SENSITIVE_INTEGRITY_VERSION),
  tokenUniquenessVersion: literal(SENSITIVE_TOKEN_UNIQUENESS_VERSION),
  envelopeIntegrityVersion: literal(SENSITIVE_ENVELOPE_INTEGRITY_VERSION),
  caseBindingVersion: literal(SENSITIVE_CASE_BINDING_VERSION),
  vaultVersion: literal(SENSITIVE_VAULT_VERSION),
  cipherVersion: literal(SENSITIVE_VAULT_CIPHER_VERSION),
  claims: array(sensitiveIntegrityClaimSchema).min(1),
  tokenMinChars: literal(SENSITIVE_INTEGRITY_TOKEN_MIN_CHARS),
  tokenMaxChars: literal(SENSITIVE_INTEGRITY_TOKEN_MAX_CHARS),
  tokenLabels: array(strictObject({
    categoryId: sensitiveCategoryIdSchema,
    tokenLabel: string().min(1).max(32)
  })).min(1),
  tokenIssueCodes: array(sensitiveIntegrityCodeSchema).min(1),
  issueCodes: array(sensitiveIntegrityIssueCodeSchema).min(1),
  inputCodes: array(sensitiveIntegrityCodeSchema).min(1),
  vaultCodes: array(sensitiveVaultCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => [...left].sort().join() === [...right].sort().join();
  if (!same(contract.claims, SENSITIVE_INTEGRITY_CLAIMS)) invalid("The pin omits a claim");
  if (!same(contract.tokenIssueCodes, SENSITIVE_TOKEN_ISSUE_CODES)) invalid("The pin omits a token issue code");
  if (!same(contract.issueCodes, SENSITIVE_INTEGRITY_ISSUE_CODES)) invalid("The pin omits an issue code");
  if (SENSITIVE_INTEGRITY_ISSUE_CODES.some((code) => !(code in sensitiveIntegrityMessages) && !(code in sensitiveVaultMessages)))
    invalid("An issue code has no message");
  if (contract.tokenLabels.length !== sensitiveCategoryCatalog.categories.length)
    invalid("The pin does not cover every category");
  for (const entry of sensitiveCategoryCatalog.categories) {
    const pinned = contract.tokenLabels.find((item) => item.categoryId === entry.id);
    if (pinned === void 0 || pinned.tokenLabel !== entry.tokenLabel)
      invalid(`The pin disagrees about the label for ${entry.id}`);
  }
  if (!same(contract.vaultCodes, sensitiveVaultCodeSchema.options)) invalid("The pin omits a vault code");
});
({
  claims: [...SENSITIVE_INTEGRITY_CLAIMS],
  tokenLabels: sensitiveCategoryCatalog.categories.map((entry) => ({
    categoryId: entry.id,
    tokenLabel: entry.tokenLabel
  })),
  tokenIssueCodes: [...SENSITIVE_TOKEN_ISSUE_CODES],
  issueCodes: [...SENSITIVE_INTEGRITY_ISSUE_CODES],
  inputCodes: Object.keys(sensitiveIntegrityMessages).filter((code) => code.startsWith("SENSITIVE_INTEGRITY_") && [
    "SENSITIVE_INTEGRITY_INPUT_INVALID",
    "SENSITIVE_INTEGRITY_KEY_MISSING",
    "SENSITIVE_INTEGRITY_CLAIM_UNKNOWN"
  ].includes(code))
});
new Set(sensitiveCategoryCatalog.categories.map((entry) => entry.tokenLabel));
const SENSITIVE_RECOVERY_VERSION = "sensitive-recovery-v1";
const SENSITIVE_RECOVERY_WARNING_VERSION = "recovery-warning-v1";
const SENSITIVE_RECOVERY_GRANT_VERSION = "recovery-grant-v1";
const SENSITIVE_RECOVERY_RECEIPT_VERSION = "recovery-receipt-v1";
const SENSITIVE_RECOVERY_SECTION = "04_审计与恢复";
const SENSITIVE_RECOVERED_NAME = "recovered-mapping.json";
const SENSITIVE_RECOVERY_STAGING_SUFFIX = ".staging";
const SENSITIVE_RECOVERY_CHECKPOINTS = ["plaintext-staged"];
const SENSITIVE_RECOVERY_STEPS = [
  "warning",
  "confirmation",
  "internal-output",
  "fail-safe-close"
];
const SENSITIVE_RECOVERY_WARNING_FACTS = [
  "reveals-real-identities",
  "identity-count",
  "stays-internal",
  "is-recorded",
  "no-sharing"
];
const SENSITIVE_RECOVERY_CODES = [
  "SENSITIVE_RECOVERY_INPUT_INVALID",
  "SENSITIVE_RECOVERY_SESSION_CLOSED",
  "SENSITIVE_RECOVERY_WARNING_ABSENT",
  "SENSITIVE_RECOVERY_WARNING_DRIFT",
  "SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED",
  "SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH",
  "SENSITIVE_RECOVERY_CONFIRMATION_REPLAY",
  "SENSITIVE_RECOVERY_GRANT_UNKNOWN",
  "SENSITIVE_RECOVERY_GRANT_SPENT",
  "SENSITIVE_RECOVERY_REALM_MISMATCH",
  "SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN",
  "SENSITIVE_RECOVERY_TARGET_FORBIDDEN",
  "SENSITIVE_RECOVERY_DECRYPT_FAILED",
  "SENSITIVE_RECOVERY_WRITE_FAILED"
];
const sensitiveRecoveryMessages = Object.freeze({
  SENSITIVE_RECOVERY_INPUT_INVALID: "恢复请求无效（案件编号、主密钥或回调不合法），未开始恢复。",
  SENSITIVE_RECOVERY_SESSION_CLOSED: "恢复会话已关闭；关闭后不再接受确认或写入，需重新开始流程。",
  SENSITIVE_RECOVERY_WARNING_ABSENT: "确认未附上警示内容；只有摘要不能算作已经看过警示。",
  SENSITIVE_RECOVERY_WARNING_DRIFT: "所附警示内容与其摘要不符，警示已被改动，拒绝确认。",
  SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED: "缺少律师确认（摘要或确认人），不能恢复。",
  SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH: "确认指向的是另一份警示，不是本次恢复的警示。",
  SENSITIVE_RECOVERY_CONFIRMATION_REPLAY: "同一份警示只能确认一次。",
  SENSITIVE_RECOVERY_GRANT_UNKNOWN: "该确认凭据不是本次会话签发的，拒绝恢复。",
  SENSITIVE_RECOVERY_GRANT_SPENT: "该确认凭据已被使用；失败即关闭，需重新确认。",
  SENSITIVE_RECOVERY_REALM_MISMATCH: "凭据或信封所指的案件与本次恢复的案件不一致。",
  SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN: "目标在发布区，恢复明文绝不写入发布区。",
  SENSITIVE_RECOVERY_TARGET_FORBIDDEN: "目标不在内部区「审计与恢复」分节，或文件名不是约定的恢复文件名。",
  SENSITIVE_RECOVERY_DECRYPT_FAILED: "解密失败（校验和不符或密钥不匹配），已安全终止且未写出任何内容。",
  SENSITIVE_RECOVERY_WRITE_FAILED: "写入内部区失败，已丢弃暂存文件且未留下部分内容。"
});
const sensitiveRecoveryCodeSchema = _enum(SENSITIVE_RECOVERY_CODES);
const sensitiveRecoveryStepSchema = _enum(SENSITIVE_RECOVERY_STEPS);
strictObject({
  schemaVersion: literal(1),
  recoveryVersion: literal(SENSITIVE_RECOVERY_VERSION),
  warningVersion: literal(SENSITIVE_RECOVERY_WARNING_VERSION),
  grantVersion: literal(SENSITIVE_RECOVERY_GRANT_VERSION),
  receiptVersion: literal(SENSITIVE_RECOVERY_RECEIPT_VERSION),
  recoverySection: literal(SENSITIVE_RECOVERY_SECTION),
  recoveredName: literal(SENSITIVE_RECOVERED_NAME),
  stagingSuffix: literal(SENSITIVE_RECOVERY_STAGING_SUFFIX),
  checkpoints: array(_enum(SENSITIVE_RECOVERY_CHECKPOINTS)).min(1),
  steps: array(sensitiveRecoveryStepSchema).min(1),
  warningFacts: array(_enum(SENSITIVE_RECOVERY_WARNING_FACTS)).min(1),
  warningTemplates: record(_enum(SENSITIVE_RECOVERY_WARNING_FACTS), string().min(1)),
  categories: array(sensitiveCategoryIdSchema).min(1),
  codes: array(sensitiveRecoveryCodeSchema).min(1),
  vaultVersion: literal(SENSITIVE_VAULT_VERSION),
  vaultCodes: array(sensitiveVaultCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => [...left].sort().join() === [...right].sort().join();
  if (!same(contract.codes, SENSITIVE_RECOVERY_CODES)) invalid("The pin omits a recovery code");
  if (!same(contract.steps, SENSITIVE_RECOVERY_STEPS)) invalid("The pin omits a step");
  if (!same(contract.warningFacts, SENSITIVE_RECOVERY_WARNING_FACTS))
    invalid("The pin omits a warning fact");
  if (!same(Object.keys(contract.warningTemplates), SENSITIVE_RECOVERY_WARNING_FACTS))
    invalid("The warning does not say exactly the facts it declares");
  for (const required2 of ["warning", "internal-output", "fail-safe-close"]) {
    if (!contract.steps.includes(required2)) invalid(`The flow no longer declares ${required2}`);
  }
  if (SENSITIVE_RECOVERY_CODES.some((code) => sensitiveRecoveryMessages[code].length === 0))
    invalid("A recovery code has no sentence");
  if (!same(contract.categories, sensitiveCategoryCatalog.categories.map((entry) => entry.id)))
    invalid("The pin does not cover every category");
  if (!same(contract.vaultCodes, sensitiveVaultCodeSchema.options)) invalid("The pin omits a vault code");
});
const sensitiveRecoveryWarningTemplates = Object.freeze({
  "reveals-real-identities": "本次恢复会把代称还原为真实身份，明文将出现在内部工作区。",
  "identity-count": "将被还原的条目数为 %d 项，涉及 %d 个取值。",
  "stays-internal": `恢复结果只写入内部区「${SENSITIVE_RECOVERY_SECTION}」，不会写入发布区，也不会进入 Agent 可读目录。`,
  "is-recorded": "本次恢复与确认人将被记入审计。",
  "no-sharing": "恢复结果不得对外提供；确需交付，请另行重新发布。"
});
function renderRecoveryWarning(recordCount, valueCount) {
  const rendered = {};
  for (const fact of SENSITIVE_RECOVERY_WARNING_FACTS) {
    const template = sensitiveRecoveryWarningTemplates[fact];
    rendered[fact] = template.includes("%d") ? template.replace("%d", String(recordCount)).replace("%d", String(valueCount)) : template;
  }
  return rendered;
}
({
  checkpoints: [...SENSITIVE_RECOVERY_CHECKPOINTS],
  steps: [...SENSITIVE_RECOVERY_STEPS],
  warningFacts: [...SENSITIVE_RECOVERY_WARNING_FACTS],
  warningTemplates: { ...sensitiveRecoveryWarningTemplates },
  categories: sensitiveCategoryCatalog.categories.map((entry) => entry.id),
  codes: [...SENSITIVE_RECOVERY_CODES]
});
const SENSITIVE_AUDIT_VERSION = "sensitive-audit-v1";
const SENSITIVE_AUDIT_ENTRY_VERSION = "audit-entry-v1";
const SENSITIVE_AUDIT_SECTION = "04_审计与恢复";
const SENSITIVE_AUDIT_NAME = "audit-log.jsonl";
const SENSITIVE_AUDIT_REDACTION = "[已屏蔽]";
const SENSITIVE_AUDIT_STEPS = [
  "identifiers-only",
  "scrub-before-write",
  "append-internally"
];
const SENSITIVE_AUDIT_FIELD_KINDS = ["identifier", "action", "outcome"];
const SENSITIVE_AUDIT_FIELD_RULES = [
  "no-document-text",
  "no-key-material",
  "no-restored-value",
  "no-absolute-path",
  "closed-set"
];
const SENSITIVE_AUDIT_FIELDS = [
  { name: "entryVersion", kind: "outcome" },
  { name: "caseId", kind: "identifier" },
  { name: "actor", kind: "identifier" },
  { name: "action", kind: "action" },
  { name: "outcome", kind: "outcome" },
  { name: "occurredAt", kind: "outcome" },
  { name: "correlationId", kind: "identifier" },
  { name: "objectId", kind: "identifier" },
  { name: "categoryId", kind: "identifier" },
  { name: "recordCount", kind: "outcome" },
  { name: "redactedCount", kind: "outcome" },
  { name: "redactionLabels", kind: "outcome" }
];
const SENSITIVE_AUDIT_ACTIONS = [
  "case-opened",
  "documents-imported",
  "text-scanned",
  "entities-resolved",
  "mapping-sealed",
  "review-decided",
  "release-planned",
  "release-published",
  "mapping-verified",
  "mapping-recovered"
];
const SENSITIVE_AUDIT_OUTCOMES = [
  "succeeded",
  "refused",
  "failed",
  "abstained"
];
const SENSITIVE_AUDIT_SCRUBBED_FIELDS = [
  "actor",
  "objectId",
  "correlationId"
];
const SENSITIVE_AUDIT_POLICY_FIELDS = ["mode", "reduction", "internalOnly"];
const SENSITIVE_AUDIT_STRUCTURAL_LABELS = [
  "id-card",
  "bank-card",
  "mobile",
  "telephone",
  "e-mail",
  "case-number",
  "unified-code"
];
const SENSITIVE_AUDIT_CODES = [
  "SENSITIVE_AUDIT_INPUT_INVALID",
  "SENSITIVE_AUDIT_FIELD_UNKNOWN",
  "SENSITIVE_AUDIT_ACTION_UNKNOWN",
  "SENSITIVE_AUDIT_OUTCOME_UNKNOWN",
  "SENSITIVE_AUDIT_ACTOR_INVALID",
  "SENSITIVE_AUDIT_OBJECT_ID_INVALID",
  "SENSITIVE_AUDIT_CORRELATION_INVALID",
  "SENSITIVE_AUDIT_TIME_INVALID",
  "SENSITIVE_AUDIT_COUNT_INVALID",
  "SENSITIVE_AUDIT_TARGET_FORBIDDEN",
  "SENSITIVE_AUDIT_WRITE_FAILED"
];
const sensitiveAuditMessages = Object.freeze({
  SENSITIVE_AUDIT_INPUT_INVALID: "审计条目无效（案件编号或类别不在允许范围），未记录。",
  SENSITIVE_AUDIT_FIELD_UNKNOWN: "审计条目带有本层不认识的字段，拒绝记录。",
  SENSITIVE_AUDIT_ACTION_UNKNOWN: "动作不在允许列表内，拒绝记录。",
  SENSITIVE_AUDIT_OUTCOME_UNKNOWN: "结果不在允许列表内，拒绝记录。",
  SENSITIVE_AUDIT_ACTOR_INVALID: "操作人标识为空、含换行或超出长度上限，拒绝记录。",
  SENSITIVE_AUDIT_OBJECT_ID_INVALID: "对象标识为空、含换行或超出长度上限，拒绝记录。",
  SENSITIVE_AUDIT_CORRELATION_INVALID: "关联编号含不允许的字符或超出长度上限，拒绝记录。",
  SENSITIVE_AUDIT_TIME_INVALID: "发生时间不是约定格式（UTC ISO-8601），拒绝记录。",
  SENSITIVE_AUDIT_COUNT_INVALID: "计数不是非负整数或超出上限，拒绝记录。",
  SENSITIVE_AUDIT_TARGET_FORBIDDEN: "审计日志只能写入内部区「审计与恢复」，且文件名必须固定。",
  SENSITIVE_AUDIT_WRITE_FAILED: "写入审计日志失败，未留下半行内容。"
});
const sensitiveAuditCodeSchema = _enum(SENSITIVE_AUDIT_CODES);
const sensitiveAuditActionSchema = _enum(SENSITIVE_AUDIT_ACTIONS);
const sensitiveAuditOutcomeSchema = _enum(SENSITIVE_AUDIT_OUTCOMES);
const sensitiveAuditFieldKindSchema = _enum(SENSITIVE_AUDIT_FIELD_KINDS);
strictObject({
  schemaVersion: literal(1),
  auditVersion: literal(SENSITIVE_AUDIT_VERSION),
  entryVersion: literal(SENSITIVE_AUDIT_ENTRY_VERSION),
  auditSection: literal(SENSITIVE_AUDIT_SECTION),
  auditName: literal(SENSITIVE_AUDIT_NAME),
  appendTempSuffix: literal(".writing"),
  steps: array(_enum(SENSITIVE_AUDIT_STEPS)).min(1),
  fieldRules: array(_enum(SENSITIVE_AUDIT_FIELD_RULES)).min(1),
  fields: array(strictObject({
    name: string().min(1),
    kind: sensitiveAuditFieldKindSchema
  })).min(1),
  // The fields the screen covers, declared here as well so a reader can check
  // "which fields may carry text" against the pin without a round trip.  Without
  // this key in the schema the pin could drop it entirely and still validate,
  // which would leave the second clause with nothing in the pin to point at.
  scrubbedFields: array(_enum(SENSITIVE_AUDIT_SCRUBBED_FIELDS)).min(1),
  policyFields: array(_enum(SENSITIVE_AUDIT_POLICY_FIELDS)).min(1),
  actions: array(sensitiveAuditActionSchema).min(1),
  outcomes: array(sensitiveAuditOutcomeSchema).min(1),
  secretLabels: array(_enum(SENSITIVE_VAULT_SECRET_LABELS)).min(1),
  redaction: literal(SENSITIVE_AUDIT_REDACTION),
  limits: strictObject({
    actorChars: number().int().positive(),
    objectChars: number().int().positive(),
    correlationChars: number().int().positive(),
    redactionLabels: number().int().positive(),
    recordCount: number().int().positive()
  }),
  structuralLabels: array(_enum(SENSITIVE_AUDIT_STRUCTURAL_LABELS)).min(1),
  codes: array(sensitiveAuditCodeSchema).min(1),
  vaultVersion: literal(SENSITIVE_VAULT_VERSION),
  vaultCodes: array(sensitiveVaultCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => [...left].sort().join() === [...right].sort().join();
  if (!same(contract.codes, SENSITIVE_AUDIT_CODES)) invalid("The pin omits an audit code");
  if (!same(contract.actions, SENSITIVE_AUDIT_ACTIONS)) invalid("The pin omits an action");
  if (!same(contract.outcomes, SENSITIVE_AUDIT_OUTCOMES)) invalid("The pin omits an outcome");
  if (!same(contract.steps, SENSITIVE_AUDIT_STEPS)) invalid("The pin omits a step");
  if (!same(contract.structuralLabels, SENSITIVE_AUDIT_STRUCTURAL_LABELS))
    invalid("The pin omits a structural pattern");
  if (!same(
    contract.fields.map((field) => field.name),
    SENSITIVE_AUDIT_FIELDS.map((field) => field.name)
  ))
    invalid("The pin omits an audit field");
  if (new Set(contract.fields.map((field) => field.kind)).size !== SENSITIVE_AUDIT_FIELD_KINDS.length)
    invalid("A field kind is unrepresented in the pin");
  if (!same(contract.fieldRules, SENSITIVE_AUDIT_FIELD_RULES))
    invalid("The pin omits a field rule");
  if (!same(contract.scrubbedFields, SENSITIVE_AUDIT_SCRUBBED_FIELDS))
    invalid("The pin omits a scrubbed field");
  if (!same(contract.policyFields, SENSITIVE_AUDIT_POLICY_FIELDS))
    invalid("The pin omits a policy field");
  for (const required2 of ["identifiers-only", "scrub-before-write"])
    if (!contract.steps.includes(required2)) invalid(`The log no longer declares ${required2}`);
  if (contract.auditSection === SENSITIVE_PUBLISH_ROOT_NAME)
    invalid("The audit section is the publish area");
  if (SENSITIVE_AUDIT_CODES.some((code) => sensitiveAuditMessages[code].length === 0))
    invalid("An audit code has no sentence");
  if (!same(contract.secretLabels, SENSITIVE_VAULT_SECRET_LABELS)) invalid("The pin omits a secret label");
  if (!same(contract.vaultCodes, sensitiveVaultCodeSchema.options)) invalid("The pin omits a vault code");
});
({
  steps: [...SENSITIVE_AUDIT_STEPS],
  fieldRules: [...SENSITIVE_AUDIT_FIELD_RULES],
  fields: SENSITIVE_AUDIT_FIELDS.map((field) => ({ name: field.name, kind: field.kind })),
  scrubbedFields: [...SENSITIVE_AUDIT_SCRUBBED_FIELDS],
  policyFields: [...SENSITIVE_AUDIT_POLICY_FIELDS],
  actions: [...SENSITIVE_AUDIT_ACTIONS],
  outcomes: [...SENSITIVE_AUDIT_OUTCOMES],
  secretLabels: [...SENSITIVE_VAULT_SECRET_LABELS],
  structuralLabels: [...SENSITIVE_AUDIT_STRUCTURAL_LABELS],
  codes: [...SENSITIVE_AUDIT_CODES]
});
const SENSITIVE_SIGN_VERSION = "sensitive-signature-v1";
const SENSITIVE_SIGN_RECORD_VERSION = "release-signature-v1";
const SENSITIVE_SIGN_SECTION = "04_审计与恢复";
const SENSITIVE_SIGN_NAME = "release-signatures.jsonl";
const SENSITIVE_SIGN_MANIFEST_NAME = "manifest.json";
const SENSITIVE_SIGN_TEMP_SUFFIX = ".writing";
const SENSITIVE_SIGN_STEPS = [
  "reviewer-recorded",
  "rules-version-recorded",
  "report-attested",
  "materials-rehashed"
];
const SENSITIVE_SIGN_FIELD_KINDS = [
  "release",
  "signer",
  "rules",
  "report",
  "materials",
  "identifier",
  "outcome"
];
const SENSITIVE_SIGN_FIELD_RULES = [
  "no-document-text",
  "no-key-material",
  "no-restored-value",
  "no-absolute-path",
  "closed-set"
];
const SENSITIVE_SIGN_SCREEN_POLICIES = ["refuse", "rewrite"];
const SENSITIVE_SIGN_REVIEWER_PATTERN = "^[A-Za-z0-9._-]{1,64}$";
const SENSITIVE_SIGN_CORRELATION_PATTERN = "^[A-Za-z0-9._-]{1,64}$";
const SENSITIVE_SIGN_FIELDS = [
  { name: "recordVersion", kind: "outcome" },
  { name: "releaseId", kind: "release" },
  { name: "manifestDigest", kind: "release" },
  { name: "reviewer", kind: "signer" },
  { name: "ruleSetVersion", kind: "rules" },
  { name: "policyVersion", kind: "rules" },
  { name: "reportDigest", kind: "report" },
  { name: "reportDocumentCount", kind: "report" },
  { name: "reportRefusedCount", kind: "report" },
  { name: "materialCount", kind: "materials" },
  { name: "materialRoot", kind: "materials" },
  { name: "signedAt", kind: "outcome" },
  { name: "correlationId", kind: "identifier" }
];
const SENSITIVE_SIGN_STEP_KINDS = [
  { step: "reviewer-recorded", kind: "signer" },
  { step: "rules-version-recorded", kind: "rules" },
  { step: "report-attested", kind: "report" },
  { step: "materials-rehashed", kind: "materials" }
];
const SENSITIVE_SIGN_SCRUBBED_FIELDS = ["reviewer", "correlationId"];
const SENSITIVE_SIGN_SCREEN_POLICY = [
  { field: "reviewer", policy: "refuse" },
  { field: "correlationId", policy: "rewrite" }
];
const SENSITIVE_SIGN_MANIFEST_KEYS = [
  "schemaVersion",
  "releaseVersion",
  "releaseId",
  "entries",
  "counts",
  "contentDigest",
  "provenance"
];
const SENSITIVE_SIGN_PROVENANCE_KEYS = [
  "sourcePlanDigest",
  "indexDigest",
  "reportDigest"
];
const SENSITIVE_SIGN_MATERIAL_KEYS = ["path", "byteSize", "digest"];
const SENSITIVE_SIGN_REPORT_KEYS = [
  "schemaVersion",
  "publishVersion",
  "releaseId",
  "documents",
  "findings",
  "byKind",
  "byFamily",
  "stats",
  "reportDigest"
];
const SENSITIVE_SIGN_REPORT_STATS_KEYS = [
  "documentCount",
  "converged",
  "refusedReferenceCount"
];
const SENSITIVE_SIGN_CODES = [
  "SENSITIVE_SIGN_INPUT_INVALID",
  "SENSITIVE_SIGN_FIELD_UNKNOWN",
  "SENSITIVE_SIGN_REVIEWER_INVALID",
  "SENSITIVE_SIGN_CORRELATION_INVALID",
  "SENSITIVE_SIGN_TIME_INVALID",
  "SENSITIVE_SIGN_MANIFEST_INVALID",
  "SENSITIVE_SIGN_REPORT_ABSENT",
  "SENSITIVE_SIGN_REPORT_DRIFT",
  "SENSITIVE_SIGN_REPORT_BLOCKED",
  "SENSITIVE_SIGN_MATERIAL_MISSING",
  "SENSITIVE_SIGN_MATERIAL_MISMATCH",
  "SENSITIVE_SIGN_ALREADY_SIGNED",
  "SENSITIVE_SIGN_LEDGER_INVALID",
  "SENSITIVE_SIGN_LEDGER_TRUNCATED",
  "SENSITIVE_SIGN_TARGET_FORBIDDEN",
  "SENSITIVE_SIGN_WRITE_FAILED"
];
const sensitiveSignMessages = Object.freeze({
  SENSITIVE_SIGN_INPUT_INVALID: "签署请求无效，未记录。",
  SENSITIVE_SIGN_FIELD_UNKNOWN: "签署记录带有本层不认识的字段，拒绝记录。",
  SENSITIVE_SIGN_REVIEWER_INVALID: "复核人必须是标识（不是姓名），且不得包含被屏蔽的内容或超出长度上限；拒绝记录。",
  SENSITIVE_SIGN_CORRELATION_INVALID: "关联编号含不允许的字符或超出长度上限，拒绝记录。",
  SENSITIVE_SIGN_TIME_INVALID: "签署时间不是约定格式（UTC ISO-8601），拒绝记录。",
  SENSITIVE_SIGN_MANIFEST_INVALID: "版本清单的形状不是本层认识的那一份，拒绝签署。",
  SENSITIVE_SIGN_REPORT_ABSENT: "没有安全报告，无法签署。",
  SENSITIVE_SIGN_REPORT_DRIFT: "安全报告与清单互相矛盾（报告自身摘要、所属版本或清单绑定不一致），拒绝签署。",
  SENSITIVE_SIGN_REPORT_BLOCKED: "安全报告本身自洽，但列出了阻断项（未收敛或存在被拒引用），拒绝签署。",
  SENSITIVE_SIGN_MATERIAL_MISSING: "清单声明的材料在版本目录里找不到，或路径不落在版本目录内，拒绝签署。",
  SENSITIVE_SIGN_MATERIAL_MISMATCH: "材料的字节数或摘要与清单声明不一致，拒绝签署。",
  SENSITIVE_SIGN_ALREADY_SIGNED: "该发布版本已经有一份签署记录，本层不接受第二次签署。",
  SENSITIVE_SIGN_LEDGER_INVALID: "签署台账存在但读不出来，无法证明该版本尚未签署，拒绝写入。",
  SENSITIVE_SIGN_LEDGER_TRUNCATED: "签署台账最后一行不完整，已保留原始内容并暂停签署；请先核验台账，不会自动截断。",
  SENSITIVE_SIGN_TARGET_FORBIDDEN: "签署台账只能写入内部区「审计与恢复」，且文件名必须固定。",
  SENSITIVE_SIGN_WRITE_FAILED: "写入签署台账失败，请核验台账状态；不会自动重试或删改已有内容。"
});
const sensitiveSignCodeSchema = _enum(SENSITIVE_SIGN_CODES);
const sensitiveSignStepSchema = _enum(SENSITIVE_SIGN_STEPS);
const sensitiveSignFieldKindSchema = _enum(SENSITIVE_SIGN_FIELD_KINDS);
const sensitiveSignScreenPolicySchema = _enum(SENSITIVE_SIGN_SCREEN_POLICIES);
strictObject({
  schemaVersion: literal(1),
  signVersion: literal(SENSITIVE_SIGN_VERSION),
  recordVersion: literal(SENSITIVE_SIGN_RECORD_VERSION),
  signatureSection: literal(SENSITIVE_SIGN_SECTION),
  signatureName: literal(SENSITIVE_SIGN_NAME),
  signatureTempSuffix: literal(SENSITIVE_SIGN_TEMP_SUFFIX),
  manifestName: literal(SENSITIVE_SIGN_MANIFEST_NAME),
  steps: array(sensitiveSignStepSchema).min(1),
  stepKinds: array(strictObject({
    step: sensitiveSignStepSchema,
    kind: sensitiveSignFieldKindSchema
  })).min(1),
  fieldRules: array(_enum(SENSITIVE_SIGN_FIELD_RULES)).min(1),
  fields: array(strictObject({
    name: string().min(1),
    kind: sensitiveSignFieldKindSchema
  })).min(1),
  fieldKinds: array(sensitiveSignFieldKindSchema).min(1),
  scrubbedFields: array(_enum(SENSITIVE_SIGN_SCRUBBED_FIELDS)).min(1),
  screenPolicy: array(strictObject({
    field: _enum(SENSITIVE_SIGN_SCRUBBED_FIELDS),
    policy: sensitiveSignScreenPolicySchema
  })).min(1),
  // The two shapes travel as their source text, and the schema closes over them
  // for the same reason it closes over the field table: a pin that kept a
  // `reviewer` field but lost the pattern that makes it an identifier would still
  // have the shape of a complete document while accepting a personal name.
  reviewerPattern: literal(SENSITIVE_SIGN_REVIEWER_PATTERN),
  correlationPattern: literal(SENSITIVE_SIGN_CORRELATION_PATTERN),
  manifestKeys: array(_enum(SENSITIVE_SIGN_MANIFEST_KEYS)).min(1),
  provenanceKeys: array(_enum(SENSITIVE_SIGN_PROVENANCE_KEYS)).min(1),
  materialKeys: array(_enum(SENSITIVE_SIGN_MATERIAL_KEYS)).min(1),
  reportKeys: array(_enum(SENSITIVE_SIGN_REPORT_KEYS)).min(1),
  reportStatsKeys: array(_enum(SENSITIVE_SIGN_REPORT_STATS_KEYS)).min(1),
  limits: strictObject({
    reviewerChars: number().int().positive(),
    correlationChars: number().int().positive(),
    materials: number().int().positive(),
    materialBytes: number().int().positive(),
    digestChars: number().int().positive()
  }),
  redaction: literal(SENSITIVE_AUDIT_REDACTION),
  ruleSetVersion: literal(SENSITIVE_RULE_SET_VERSION),
  policyVersion: literal(SENSITIVE_POLICY_VERSION),
  codes: array(sensitiveSignCodeSchema).min(1),
  auditCodes: array(sensitiveAuditCodeSchema).min(1),
  vaultVersion: literal(SENSITIVE_VAULT_VERSION),
  vaultCodes: array(sensitiveVaultCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => [...left].sort().join() === [...right].sort().join();
  if (!same(contract.codes, SENSITIVE_SIGN_CODES)) invalid("The pin omits a signature code");
  if (!same(contract.steps, SENSITIVE_SIGN_STEPS)) invalid("The pin omits a step");
  if (!same(contract.fieldKinds, SENSITIVE_SIGN_FIELD_KINDS))
    invalid("The pin omits a field kind");
  if (!same(
    contract.fields.map((field) => field.name),
    SENSITIVE_SIGN_FIELDS.map((field) => field.name)
  ))
    invalid("The pin omits a signature field");
  if (new Set(contract.fields.map((field) => field.kind)).size !== SENSITIVE_SIGN_FIELD_KINDS.length)
    invalid("A field kind is unrepresented in the pin");
  if (contract.stepKinds.length !== SENSITIVE_SIGN_STEP_KINDS.length)
    invalid("The pin omits a clause");
  for (const pair of SENSITIVE_SIGN_STEP_KINDS) {
    const carried = contract.stepKinds.find((entry) => entry.step === pair.step);
    if (!carried || carried.kind !== pair.kind)
      invalid(`The pin answers ${pair.step} with the wrong kind of field`);
  }
  for (const pair of SENSITIVE_SIGN_STEP_KINDS)
    if (!contract.fields.some((field) => field.kind === pair.kind))
      invalid(`No field answers ${pair.step}`);
  for (const kind of ["signer", "rules", "report", "materials"])
    if (!contract.fieldKinds.includes(kind)) invalid(`The pin omits the ${kind} kind`);
  if (!same(contract.fieldRules, SENSITIVE_SIGN_FIELD_RULES))
    invalid("The pin omits a field rule");
  if (!same(contract.scrubbedFields, SENSITIVE_SIGN_SCRUBBED_FIELDS))
    invalid("The pin omits a scrubbed field");
  if (contract.screenPolicy.length !== SENSITIVE_SIGN_SCREEN_POLICY.length)
    invalid("The pin omits a screen policy");
  for (const entry of SENSITIVE_SIGN_SCREEN_POLICY) {
    const carried = contract.screenPolicy.find((item) => item.field === entry.field);
    if (!carried || carried.policy !== entry.policy)
      invalid(`The pin gives ${entry.field} the wrong screen policy`);
  }
  if (!same(contract.manifestKeys, SENSITIVE_SIGN_MANIFEST_KEYS))
    invalid("The pin omits a manifest key");
  if (!same(contract.provenanceKeys, SENSITIVE_SIGN_PROVENANCE_KEYS))
    invalid("The pin omits a provenance key");
  if (!same(contract.materialKeys, SENSITIVE_SIGN_MATERIAL_KEYS))
    invalid("The pin omits a material key");
  if (!same(contract.reportKeys, SENSITIVE_SIGN_REPORT_KEYS))
    invalid("The pin omits a report key");
  if (!same(contract.reportStatsKeys, SENSITIVE_SIGN_REPORT_STATS_KEYS))
    invalid("The pin omits a report statistic");
  for (const code of [
    "SENSITIVE_SIGN_REPORT_ABSENT",
    "SENSITIVE_SIGN_REPORT_DRIFT",
    "SENSITIVE_SIGN_REPORT_BLOCKED"
  ])
    if (!contract.codes.includes(code)) invalid(`The report clause lost ${code}`);
  if (!contract.screenPolicy.some((entry) => entry.field === "reviewer" && entry.policy === "refuse"))
    invalid("The reviewer is no longer gated");
  if (new RegExp(contract.reviewerPattern).test("张三"))
    invalid("The reviewer pattern accepts a personal name");
  if (!new RegExp(contract.reviewerPattern).test("lawyer-001"))
    invalid("The reviewer pattern rejects an identifier");
  if (new RegExp(contract.reviewerPattern).test("lawyer 001"))
    invalid("The reviewer pattern accepts a space");
  if (contract.correlationPattern !== contract.reviewerPattern)
    invalid("The signature handle is judged by a different shape than the audit log");
  if (contract.signatureSection === SENSITIVE_PUBLISH_ROOT_NAME)
    invalid("The signature section is the publish area");
  if (SENSITIVE_SIGN_CODES.some((code) => sensitiveSignMessages[code].length === 0))
    invalid("A signature code has no sentence");
  if (!same(contract.auditCodes, SENSITIVE_AUDIT_CODES))
    invalid("The pin omits an audit code");
  if (!same(contract.vaultCodes, sensitiveVaultCodeSchema.options))
    invalid("The pin omits a vault code");
});
({
  steps: [...SENSITIVE_SIGN_STEPS],
  stepKinds: SENSITIVE_SIGN_STEP_KINDS.map((pair) => ({ step: pair.step, kind: pair.kind })),
  fieldRules: [...SENSITIVE_SIGN_FIELD_RULES],
  fields: SENSITIVE_SIGN_FIELDS.map((field) => ({ name: field.name, kind: field.kind })),
  fieldKinds: [...SENSITIVE_SIGN_FIELD_KINDS],
  scrubbedFields: [...SENSITIVE_SIGN_SCRUBBED_FIELDS],
  screenPolicy: SENSITIVE_SIGN_SCREEN_POLICY.map((entry) => ({
    field: entry.field,
    policy: entry.policy
  })),
  manifestKeys: [...SENSITIVE_SIGN_MANIFEST_KEYS],
  provenanceKeys: [...SENSITIVE_SIGN_PROVENANCE_KEYS],
  materialKeys: [...SENSITIVE_SIGN_MATERIAL_KEYS],
  reportKeys: [...SENSITIVE_SIGN_REPORT_KEYS],
  reportStatsKeys: [...SENSITIVE_SIGN_REPORT_STATS_KEYS],
  codes: [...SENSITIVE_SIGN_CODES],
  auditCodes: [...SENSITIVE_AUDIT_CODES]
});
const legacyExportReceiptSchema = strictObject({
  sourceWorkspaceId: uuid$1(),
  releaseId: uuid$1(),
  manifestSha256: string().regex(/^[a-f0-9]{64}$/u),
  files: number().int().min(1).max(2048),
  bytes: number().int().min(1).max(68719476736),
  verified: literal(true)
});
const migrationSignatureHistorySchema = strictObject({
  sourceWorkspaceId: uuid$1(),
  format: literal("release-signature-v1"),
  releaseId: uuid$1(),
  reviewer: string().min(1).max(80),
  signedAt: string().min(1).max(40),
  manifestSha256: string().regex(/^[a-f0-9]{64}$/u),
  recordDigest: string().regex(/^[a-f0-9]{32}$/u)
});
const migrationViewSchema = strictObject({
  sourceWorkspaceId: uuid$1(),
  sourceDigest: string().regex(/^[a-f0-9]{64}$/u),
  originals: number().int().min(0).max(256),
  historyFiles: number().int().min(1).max(4096),
  decisions: number().int().min(0).max(2e4),
  batches: number().int().min(0).max(2e4),
  manualActs: number().int().min(0).max(2e3),
  publications: number().int().min(0).max(4096),
  signatures: number().int().min(0).max(4096),
  hasEncryptedMapping: boolean(),
  signatureHistory: array(migrationSignatureHistorySchema).max(50),
  signatureHistoryTruncated: boolean(),
  legacyState: strictObject({
    hasScan: boolean(),
    hasResolution: boolean(),
    hasRegion: boolean(),
    hasPreviewConfirmation: boolean(),
    policy: sensitivePolicySchema.nullable()
  }).optional(),
  legacyPublications: array(strictObject({
    releaseId: uuid$1(),
    manifestSha256: string().regex(/^[a-f0-9]{64}$/u),
    entryCount: number().int().min(1).max(2048),
    byteCount: number().int().min(0).max(68719476736)
  })).max(4096).optional(),
  pendingOperations: array(strictObject({
    operationId: uuid$1(),
    targetWorkspaceId: uuid$1(),
    state: _enum(["needs-reconcile", "registered"])
  })).max(64).optional(),
  requiresNewReview: literal(true)
});
const migrationReceiptSchema = strictObject({
  operationId: uuid$1(),
  sourceWorkspaceId: uuid$1(),
  targetWorkspaceId: uuid$1(),
  provenanceSha256: string().regex(/^[a-f0-9]{64}$/u),
  originals: number().int().min(0).max(256),
  historyFiles: number().int().min(1).max(4096),
  mappingAuthenticated: boolean(),
  requiresNewReview: literal(true)
});
const parsingBatchInputSchema = strictObject({
  workspaceId: uuidSchema,
  materialIds: array(uuidSchema).min(1).max(256).refine((ids) => new Set(ids).size === ids.length),
  mode: routeModeSchema,
  timeoutMs: number().int().min(1).max(84e4)
});
const parsingBatchSnapshotSchema = strictObject({
  batchId: uuidSchema,
  workspaceId: uuidSchema,
  state: _enum(["running", "cancelling", "completed", "cancelled", "failed"]),
  errorCode: errorCodeSchema.optional(),
  items: array(strictObject({
    materialId: uuidSchema,
    state: _enum(["queued", "running", "succeeded", "failed", "cancelled"]),
    stage: string().regex(/^[a-z][a-z0-9-]{0,63}$/).optional(),
    percent: number().int().min(0).max(100).optional(),
    route: routeSummarySchema.optional(),
    errorCode: errorCodeSchema.optional()
  })).min(1).max(256)
}).superRefine((batch, ctx) => {
  if (new Set(batch.items.map((item) => item.materialId)).size !== batch.items.length) ctx.addIssue({ code: "custom", message: "Duplicate material" });
  if (batch.state === "failed" && !batch.errorCode) ctx.addIssue({ code: "custom", message: "Missing batch failure" });
  if (batch.errorCode && batch.state !== "failed" && batch.state !== "running" && batch.state !== "cancelling") ctx.addIssue({ code: "custom", message: "Unexpected batch failure" });
  for (const item of batch.items) {
    if (item.route && (item.route.workspaceId !== batch.workspaceId || item.route.materialId !== item.materialId || item.route.status !== item.state || item.route.errorCode !== item.errorCode)) ctx.addIssue({ code: "custom", message: "Route binding mismatch" });
    if (item.state === "succeeded" && !item.route) ctx.addIssue({ code: "custom", message: "Missing successful route" });
    if (!["running", "cancelling"].includes(batch.state) && ["queued", "running"].includes(item.state)) ctx.addIssue({ code: "custom", message: "Terminal batch has live items" });
  }
});
const workspaceChannel = "case-redactor:workspace:v1";
const caseLabelSchema = string().trim().min(1).max(80).regex(/^[^\u0000-\u001f\u007f]+$/);
const workspaceSummarySchema = strictObject({
  workspaceId: uuidSchema,
  caseLabel: caseLabelSchema,
  revision: number().int().min(1).max(99999999),
  publication: literal("unpublished"),
  storageFormat: _enum(["legacy-v1", "activation-v2"]).optional()
});
const workspaceMessages = Object.freeze({
  ...ERROR_MESSAGES,
  ...importMessages,
  ...sensitiveVaultMessages,
  ...sensitivePassphraseMessages,
  SENSITIVE_MIGRATION_INVALID: "迁移认证参数或两次新口令校验未通过，未登记新副本。",
  MIGRATION_SOURCE_CHANGED: "旧工作区的已验证内容已变化，请重新查看迁移预检。",
  MIGRATION_LIMIT: "迁移选择集超过 2048 个文件或保护资源上限，原件已保留，未登记副本。",
  MIGRATION_INDETERMINATE: "迁移结果待确认，请保留操作编号与现场。未完成验证的副本不能继续处理。",
  INVALID_REQUEST: "工作区请求格式不符合约定。",
  FORBIDDEN: "此页面无权操作工作区。",
  BUSY: "工作区正在处理另一项操作，请稍后重试。",
  WORKSPACE_COLLISION: "目标目录已存在。请选择另一个发布父目录，已有内容不会被覆盖。",
  WORKSPACE_INVALID: "工作区结构或清单校验未通过，已停止操作。",
  WORKSPACE_VERSION: "此工作区的数据版本不受当前应用支持。",
  WORKSPACE_READ_ONLY: "旧格式工作区以只读方式打开。请显式迁移到新副本后继续处理。",
  WORKSPACE_CONFLICT: "清单版本已变化，请重新打开工作区。",
  WORKSPACE_IO: "本地工作区操作未完成，请检查目录权限和可用空间。",
  WORKSPACE_RECOVERY: "中断恢复尚未完成或记录校验失败，已阻止继续处理。请保留工作区并检查目录权限。",
  INVALID_RESPONSE: "工作区响应校验未通过。"
});
const errorSchema = union(Object.keys(workspaceMessages).map((code) => strictObject({
  code: literal(code),
  message: literal(workspaceMessages[code])
})));
const base$2 = { protocolVersion: literal(1), requestId: uuidSchema };
const workspaceRequestSchema = discriminatedUnion("action", [
  strictObject({ ...base$2, action: literal("create"), caseLabel: caseLabelSchema }),
  strictObject({ ...base$2, action: _enum(["open", "status", "import-files", "import-folder", "list-imports", "list-routes"]) }),
  strictObject({ ...base$2, action: literal("route-material"), materialId: uuidSchema, mode: routeModeSchema, timeoutMs: number().int().min(1).max(84e4) }),
  strictObject({ ...base$2, action: literal("route-batch"), ...parsingBatchInputSchema.shape }),
  strictObject({ ...base$2, action: _enum(["route-batch-status", "route-batch-cancel"]), workspaceId: uuidSchema, batchId: uuidSchema }),
  strictObject({ ...base$2, action: literal("migration.inspect") }),
  strictObject({
    ...base$2,
    action: literal("history.export"),
    workspaceId: uuidSchema,
    releaseId: uuidSchema,
    sourceDigest: string().regex(/^[a-f0-9]{64}$/u)
  }),
  strictObject({ ...base$2, action: literal("migration.cancel"), workspaceId: uuidSchema }),
  strictObject({
    ...base$2,
    action: literal("migration.run"),
    workspaceId: uuidSchema,
    clientToken: uuidSchema,
    sourceDigest: string().regex(/^[a-f0-9]{64}$/u),
    confirmed: literal(true)
  })
]);
const workspaceResponseSchema = discriminatedUnion("ok", [
  strictObject({
    ...base$2,
    ok: literal(true),
    workspace: workspaceSummarySchema.nullable(),
    cancelled: boolean(),
    imports: importViewSchema.optional(),
    routes: array(routeSummarySchema).max(1e4).optional(),
    route: routeSummarySchema.optional(),
    migrationView: migrationViewSchema.nullable().optional(),
    migrationReceipt: migrationReceiptSchema.optional(),
    historyExport: legacyExportReceiptSchema.optional(),
    parsingBatch: parsingBatchSnapshotSchema.optional()
  }),
  strictObject({ protocolVersion: literal(1), requestId: uuidSchema.nullable(), ok: literal(false), error: errorSchema, operationId: uuidSchema.optional() })
]);
function matchesWorkspaceResponse(input, response) {
  if (response.requestId !== input.requestId) return false;
  if (!response.ok) return true;
  if (input.action === "route-batch" || input.action === "route-batch-status" || input.action === "route-batch-cancel") {
    const batch = response.parsingBatch;
    return response.workspace?.workspaceId === input.workspaceId && !response.cancelled && !response.route && !response.routes && !response.imports && response.migrationView === void 0 && !response.migrationReceipt && !response.historyExport && !!batch && batch.workspaceId === input.workspaceId && (input.action === "route-batch" ? batch.batchId === input.requestId && batch.items.length === input.materialIds.length && batch.items.every((item, index) => item.materialId === input.materialIds[index]) : batch.batchId === input.batchId);
  }
  if (response.parsingBatch) return false;
  if (input.action === "history.export") return response.workspace?.workspaceId === input.workspaceId && !response.imports && !response.route && !response.routes && response.migrationView === void 0 && !response.migrationReceipt && (response.cancelled ? !response.historyExport : !!response.historyExport && response.historyExport.sourceWorkspaceId === input.workspaceId && response.historyExport.releaseId === input.releaseId);
  if (response.historyExport) return false;
  if (input.action === "migration.inspect") return !!response.workspace && !response.cancelled && response.migrationView !== void 0 && !response.migrationReceipt && !response.route && !response.routes && !response.imports;
  if (input.action === "migration.run") return !!response.workspace && !response.route && !response.routes && !response.imports && !response.migrationView && (response.cancelled ? !response.migrationReceipt : !!response.migrationReceipt && response.migrationReceipt.sourceWorkspaceId === input.workspaceId && response.migrationReceipt.targetWorkspaceId === response.workspace.workspaceId);
  if (response.migrationView !== void 0 || response.migrationReceipt) return false;
  if (input.action === "route-material") return !!response.workspace && !response.cancelled && !response.routes && !response.imports && !!response.route && response.route.workspaceId === response.workspace.workspaceId && response.route.materialId === input.materialId && response.route.mode === input.mode;
  if (input.action === "list-routes") return !!response.workspace && !response.cancelled && !response.route && !response.imports && !!response.routes && response.routes.every((route) => route.workspaceId === response.workspace.workspaceId);
  return !response.route && !response.routes;
}
function workspaceFailure(requestId, code) {
  return { protocolVersion: 1, requestId, ok: false, error: { code, message: workspaceMessages[code] } };
}
function createWorkspaceBridge(invoke) {
  return Object.freeze({ request: async (raw) => {
    const parsed = workspaceRequestSchema.safeParse(raw);
    if (!parsed.success) return workspaceFailure(correlationId(raw), "INVALID_REQUEST");
    try {
      const response = workspaceResponseSchema.safeParse(await invoke(workspaceChannel, parsed.data));
      if (!response.success || !matchesWorkspaceResponse(parsed.data, response.data)) return workspaceFailure(parsed.data.requestId, "INVALID_RESPONSE");
      return response.data;
    } catch {
      return workspaceFailure(parsed.data.requestId, "WORKSPACE_IO");
    }
  } });
}
const sourceBindingSchema = strictObject({
  documentId: string().min(1).max(64),
  textLength: number().int().min(0).max(1e6),
  textSha256: string().regex(/^[a-f0-9]{64}$/)
});
const sourceBindingsSchema = array(sourceBindingSchema).min(1).max(64).refine((entries) => new Set(entries.map((e) => e.documentId)).size === entries.length);
const SENSITIVE_REVIEW_VERSION = "sensitive-review-v1";
const SENSITIVE_REVIEW_RISKS = ["pending-decision", "unverified", "verified"];
const SENSITIVE_REVIEW_PENDING_RISKS = SENSITIVE_REVIEW_RISKS.slice(0, 2);
const SENSITIVE_REVIEW_AXES = ["risk", "document", "category"];
const SENSITIVE_REVIEW_SELECTOR_KEYS = ["risks", "documentIds", "categoryIds"];
const SENSITIVE_REVIEW_MAX_ROWS = 2e4;
const SENSITIVE_REVIEW_MAX_SELECTOR_VALUES = 512;
const sensitiveReviewRiskSchema = _enum(SENSITIVE_REVIEW_RISKS);
const sensitiveReviewMessages = Object.freeze({
  SENSITIVE_REVIEW_INPUT_INVALID: "发现清单输入无效（回执版本不符或缺少必要字段），未生成清单。",
  SENSITIVE_REVIEW_FILTER_INVALID: "筛选条件无效（轴名未知、取值非法或该轴没有选择任何值），未应用筛选。",
  SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN: "筛选条件指向本案不存在的材料或未扫描的类别，拒绝按空清单作答。"
});
const sensitiveReviewCodeSchema = _enum(Object.keys(sensitiveReviewMessages));
const mentionIdSchema$1 = string().min(3).max(80).regex(/^[A-Za-z0-9_-]+:\d+$/);
const entityIdSchema = string().min(3).max(64).regex(/^[a-z_]+-\d{1,6}$/);
const tokenSchema$2 = string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/);
const rowIdSchema$2 = string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const conflictIdSchema = string().min(2).max(32).regex(/^c\d+$/);
const sensitiveReviewRowSchema = strictObject({
  // `document#mention`: the mention id is already unique across the case (the
  // resolution receipt asserts it), and prefixing the document makes a row id
  // that stays unique even if a later layer indexes mentions differently.
  rowId: rowIdSchema$2,
  documentId: string().min(1).max(64),
  mentionId: mentionIdSchema$1,
  categoryId: sensitiveCategoryIdSchema,
  ruleId: string().min(3).max(64).regex(/^[a-z_]+:[a-z0-9-]+$/),
  variant: string().min(1).max(32),
  start: number().int().min(0).max(1e6),
  end: number().int().min(1).max(1e6),
  length: number().int().min(1).max(1e6),
  text: unicodeScalarTextSchema(1, 1e6),
  contextBefore: unicodeScalarTextSchema(0, 24),
  contextAfter: unicodeScalarTextSchema(0, 24),
  confidencePermille: number().int().min(1).max(1e3),
  evidence: sensitiveEvidenceSchema,
  verified: boolean(),
  // `null` on both or a value on both: a row with a token and no entity, or an
  // entity and no token, is a row the workbench could not render honestly.
  entityId: entityIdSchema.nullable(),
  suggestedToken: tokenSchema$2.nullable(),
  risk: sensitiveReviewRiskSchema,
  // Which open questions cover this row; empty rather than null so the renderer
  // never has to tell "no conflicts" apart from "not computed".
  conflictIds: array(conflictIdSchema).max(64)
}).superRefine((row, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (row.end - row.start !== row.length) invalid("Row positions disagree with its text");
  if (unicodeCodePointLength(row.text) !== row.length) invalid("Row positions disagree with its text");
  if (row.rowId !== `${row.documentId}#${row.mentionId}`) invalid("Row id disagrees with its document and mention");
  if (row.entityId === null !== (row.suggestedToken === null))
    invalid("An entity id and a token must be present or absent together");
  if (row.variant.endsWith(SENSITIVE_UNVERIFIED_SUFFIX) === row.verified)
    invalid("variant name disagrees with verified");
  const derived = row.entityId === null ? "pending-decision" : row.verified ? "verified" : "unverified";
  if (row.risk !== derived) invalid("risk disagrees with the entity and evidence it was derived from");
  if (row.risk === "pending-decision" !== row.conflictIds.length > 0)
    invalid("only an occurrence inside an open conflict waits for a decision");
});
const tallyOfRows = number().int().min(1).max(SENSITIVE_REVIEW_MAX_ROWS);
strictObject({
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  resolved: boolean(),
  documents: sourceBindingsSchema,
  rows: array(sensitiveReviewRowSchema).max(SENSITIVE_REVIEW_MAX_ROWS),
  stats: strictObject({
    rowCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    documentCount: number().int().min(1).max(64),
    pendingCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    conflictRowCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    riskCounts: partialRecord(sensitiveReviewRiskSchema, tallyOfRows),
    byDocument: partialRecord(string().min(1).max(64), tallyOfRows),
    byCategory: partialRecord(sensitiveCategoryIdSchema, tallyOfRows)
  })
}).superRefine((list, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (list.stats.rowCount !== list.rows.length) invalid("Row count disagrees with the list");
  if (new Set(list.rows.map((row) => row.rowId)).size !== list.rows.length) invalid("Two rows share one id");
  if (new Set(list.rows.map((row) => row.mentionId)).size !== list.rows.length) invalid("Two rows share one mention");
  if (list.stats.pendingCount !== list.rows.filter((row) => row.risk !== "verified").length)
    invalid("Pending count disagrees with the list");
  if (list.stats.conflictRowCount !== list.rows.filter((row) => row.conflictIds.length > 0).length)
    invalid("Conflict row count disagrees with the list");
  if (list.stats.documentCount !== list.documents.length)
    invalid("Document count disagrees with the list");
  const agrees = (tally2, reported) => [.../* @__PURE__ */ new Set([...Object.keys(tally2), ...Object.keys(reported)])].every((key) => (tally2[key] ?? 0) === (reported[key] ?? 0));
  const count2 = (pick2) => {
    const counted = {};
    for (const row of list.rows) counted[pick2(row)] = (counted[pick2(row)] ?? 0) + 1;
    return counted;
  };
  if (!agrees(count2((row) => row.risk), list.stats.riskCounts)) invalid("Risk counts disagree with the list");
  if (!agrees(count2((row) => row.documentId), list.stats.byDocument)) invalid("Per-document counts disagree with the list");
  if (!agrees(count2((row) => row.categoryId), list.stats.byCategory)) invalid("Per-category counts disagree with the list");
  const seen = /* @__PURE__ */ new Set();
  let previous = null;
  for (const row of list.rows) {
    if (row.documentId !== previous?.documentId && seen.has(row.documentId))
      invalid("A document is not contiguous in the list");
    if (previous !== null && previous.documentId === row.documentId && row.start <= previous.start)
      invalid("Rows are not in ascending document order");
    seen.add(row.documentId);
    previous = row;
  }
});
const sensitiveReviewSelectorSchema = strictObject({
  risks: array(sensitiveReviewRiskSchema).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
  documentIds: array(string().min(1).max(64)).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
  categoryIds: array(sensitiveCategoryIdSchema).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional()
}).superRefine((selector, ctx) => {
  for (const values of [selector.risks, selector.documentIds, selector.categoryIds])
    if (values !== void 0 && new Set(values).size !== values.length)
      ctx.addIssue({ code: "custom", message: "A selector axis lists one value twice" });
});
const sensitiveReviewViewSchema = strictObject({
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  selector: strictObject({
    risks: array(sensitiveReviewRiskSchema).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
    documentIds: array(string().min(1).max(64)).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional(),
    categoryIds: array(sensitiveCategoryIdSchema).min(1).max(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES).optional()
  }),
  unconstrained: boolean(),
  rows: array(sensitiveReviewRowSchema).max(SENSITIVE_REVIEW_MAX_ROWS),
  stats: strictObject({
    rowCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    matchedCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    visibleCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    hiddenCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    pendingCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    pendingVisibleCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    pendingHiddenCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS),
    pinnedBySelectorCount: number().int().min(0).max(SENSITIVE_REVIEW_MAX_ROWS)
  })
}).superRefine((view, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const stats = view.stats;
  const pendingVisible = view.rows.filter((row) => row.risk !== "verified").length;
  const visibleNonPending = view.rows.filter((row) => row.risk === "verified").length;
  if (view.rows.length !== stats.visibleCount) invalid("Visible count disagrees with the list");
  if (stats.pendingVisibleCount !== stats.pendingCount) invalid("A pending item was hidden by the filter");
  if (stats.pendingHiddenCount !== 0) invalid("A pending item was hidden by the filter");
  if (pendingVisible !== stats.pendingVisibleCount) invalid("Pending visible count disagrees with the list");
  if (stats.matchedCount !== visibleNonPending + (stats.pendingCount - stats.pinnedBySelectorCount))
    invalid("Matched count disagrees with the list");
  if (stats.visibleCount !== stats.matchedCount + stats.pinnedBySelectorCount)
    invalid("Visible count is not the union of matches and pinned items");
  if (stats.hiddenCount !== stats.rowCount - stats.visibleCount) invalid("Hidden count disagrees with the list");
  if (stats.pinnedBySelectorCount > stats.pendingCount) invalid("More pinned rows than pending rows");
  if (view.unconstrained !== (Object.keys(view.selector).length === 0))
    invalid("unconstrained disagrees with the selector");
});
strictObject({
  schemaVersion: literal(1),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  risks: array(sensitiveReviewRiskSchema).min(1),
  pendingRisks: array(sensitiveReviewRiskSchema).min(1),
  axes: array(_enum(SENSITIVE_REVIEW_AXES)).min(1),
  selectorKeys: array(_enum(SENSITIVE_REVIEW_SELECTOR_KEYS)).min(1),
  maxRows: literal(SENSITIVE_REVIEW_MAX_ROWS),
  maxSelectorValues: literal(SENSITIVE_REVIEW_MAX_SELECTOR_VALUES),
  codes: array(sensitiveReviewCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.join() === right.join();
  if (!same(contract.risks, SENSITIVE_REVIEW_RISKS)) invalid("The pin disagrees about the risk levels");
  if (!same(contract.pendingRisks, SENSITIVE_REVIEW_PENDING_RISKS)) invalid("The pin disagrees about the pending levels");
  if (!same(contract.pendingRisks, contract.risks.slice(0, contract.pendingRisks.length)))
    invalid("The pending levels are not the prefix of the risk levels");
  if (!same(contract.axes, SENSITIVE_REVIEW_AXES)) invalid("The pin omits a filter axis");
  if (!same(contract.selectorKeys, SENSITIVE_REVIEW_SELECTOR_KEYS)) invalid("The pin omits a selector key");
  if (!same(contract.codes, sensitiveReviewCodeSchema.options)) invalid("The pin omits a refusal code");
});
({
  risks: [...SENSITIVE_REVIEW_RISKS],
  pendingRisks: [...SENSITIVE_REVIEW_PENDING_RISKS],
  axes: [...SENSITIVE_REVIEW_AXES],
  selectorKeys: [...SENSITIVE_REVIEW_SELECTOR_KEYS]
});
const SENSITIVE_DECISIONS_V1 = "sensitive-decisions-v1";
const SENSITIVE_DECISIONS_VERSION = "sensitive-decisions-v2";
const SENSITIVE_DECISION_KINDS = ["confirm", "keep", "edit", "revoke"];
const SENSITIVE_DECISION_SETTLING_KINDS = ["confirm", "keep", "edit"];
const SENSITIVE_DECISION_KEEP_KIND = "keep";
const SENSITIVE_DECISION_REVOKE_KIND = "revoke";
const SENSITIVE_DECISION_UNDECIDED = "undecided";
const SENSITIVE_DECISION_ROW_STATES = [
  ...SENSITIVE_DECISION_SETTLING_KINDS,
  SENSITIVE_DECISION_UNDECIDED
];
const SENSITIVE_DECISION_RECORD_KEYS = [
  "seq",
  "rowId",
  "kind",
  "actor",
  "at",
  "token",
  "revokes",
  "valueDigest",
  "previousDigest",
  "digest",
  "contextDigest"
];
SENSITIVE_DECISION_RECORD_KEYS.filter((key) => key !== "contextDigest");
const SENSITIVE_DECISION_JOURNAL_KEYS = [
  "decisionsVersion",
  "resolutionVersion",
  "saltFingerprint",
  "records",
  "legacyHeaderPresent",
  "legacyRecordCount"
];
const SENSITIVE_DECISION_V1_JOURNAL_KEYS = SENSITIVE_DECISION_JOURNAL_KEYS.filter((key) => key !== "legacyHeaderPresent" && key !== "legacyRecordCount");
const SENSITIVE_DECISION_MAX_RECORDS = 2e4;
const SENSITIVE_DECISION_MAX_ACTOR = 64;
const SENSITIVE_DECISION_MAX_SALT = 256;
const SENSITIVE_DECISION_MAX_DOCUMENTS = 64;
const sensitiveDecisionMessages = Object.freeze({
  SENSITIVE_DECISION_INPUT_INVALID: "The decision, its actor or its time is not usable",
  SENSITIVE_DECISION_KIND_INVALID: "The act is unknown, or carries a payload that does not belong to it",
  SENSITIVE_DECISION_ROW_UNKNOWN: "The decision names an occurrence this case does not have",
  SENSITIVE_DECISION_ROW_UNPLACED: "This occurrence has no suggested token, so there is nothing to confirm",
  SENSITIVE_DECISION_VALUE_MISMATCH: "The record names a value other than the one at that occurrence",
  SENSITIVE_DECISION_TOKEN_INVALID: "The replacement token is not a token",
  SENSITIVE_DECISION_TOKEN_CONFLICT: "One entity may not carry two tokens, nor two entities share one",
  SENSITIVE_DECISION_REVOKE_STALE: "A revoke may only withdraw the decision currently in force",
  SENSITIVE_DECISION_JOURNAL_TAMPERED: "The trail does not hold together, so nothing in it can be relied on"
});
const sensitiveDecisionCodeSchema = _enum(
  Object.keys(sensitiveDecisionMessages)
);
const sensitiveDecisionDigestSchema = string().regex(/^[a-f0-9]{64}$/);
const sensitiveDecisionActorSchema = string().min(1).max(SENSITIVE_DECISION_MAX_ACTOR).regex(/^[^\u0000-\u001f\u007f\u2028\u2029]+$/);
const sensitiveDecisionAtSchema = string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/);
const sensitiveDecisionTokenSchema = string().min(3).max(40).regex(/^【[^【】\n\u2028\u2029]{1,20}\d{1,6}】$/);
const sensitiveDecisionRowIdSchema = string().regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const decisionRecordBase = strictObject({
  seq: number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS),
  rowId: sensitiveDecisionRowIdSchema,
  kind: _enum(SENSITIVE_DECISION_KINDS),
  actor: sensitiveDecisionActorSchema,
  at: sensitiveDecisionAtSchema,
  token: sensitiveDecisionTokenSchema.nullable(),
  revokes: number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS).nullable(),
  valueDigest: sensitiveDecisionDigestSchema,
  previousDigest: sensitiveDecisionDigestSchema.nullable(),
  digest: sensitiveDecisionDigestSchema
});
const decisionPayloadProblem = (record2, ctx) => {
  if (record2.kind === "edit") {
    if (record2.token === null) ctx.addIssue({ code: "custom", message: "An edit must carry its replacement token" });
    if (record2.revokes !== null) ctx.addIssue({ code: "custom", message: "An edit withdraws nothing" });
  } else if (record2.kind === SENSITIVE_DECISION_REVOKE_KIND) {
    if (record2.revokes === null) ctx.addIssue({ code: "custom", message: "A revoke must name the record it withdraws" });
    else if (record2.revokes >= record2.seq) ctx.addIssue({ code: "custom", message: "A revoke can only withdraw an earlier record" });
    if (record2.token !== null) ctx.addIssue({ code: "custom", message: "A revoke carries no token" });
  } else if (record2.token !== null || record2.revokes !== null) {
    ctx.addIssue({ code: "custom", message: `${record2.kind} carries neither a token nor a withdrawal` });
  }
};
const sensitiveDecisionV1RecordSchema = decisionRecordBase.superRefine(decisionPayloadProblem);
const sensitiveDecisionV2RecordSchema = decisionRecordBase.safeExtend({
  contextDigest: sensitiveDecisionDigestSchema.nullable()
}).superRefine((record2, ctx) => {
  decisionPayloadProblem(record2, ctx);
  if (record2.kind === SENSITIVE_DECISION_REVOKE_KIND !== (record2.contextDigest === null))
    ctx.addIssue({ code: "custom", message: "Only a revoke has no context binding" });
});
const sensitiveDecisionRecordSchema = union([
  sensitiveDecisionV1RecordSchema,
  sensitiveDecisionV2RecordSchema
]);
function decisionJournalStructureProblem(journal) {
  if (typeof journal !== "object" || journal === null || Array.isArray(journal)) return "The journal is not a record";
  const entry = journal;
  const keys = entry.decisionsVersion === SENSITIVE_DECISIONS_V1 ? SENSITIVE_DECISION_V1_JOURNAL_KEYS : SENSITIVE_DECISION_JOURNAL_KEYS;
  if (keys.some((key) => !(key in entry)) || Object.keys(entry).length !== keys.length)
    return "The journal does not carry exactly its own keys";
  const records = entry.records;
  if (!Array.isArray(records)) return "The records are not a list";
  if (records.length > SENSITIVE_DECISION_MAX_RECORDS) return "The trail is longer than a case may hold";
  let previous = null;
  for (let index = 0; index < records.length; index += 1) {
    const record2 = records[index];
    if (typeof record2 !== "object" || record2 === null || Array.isArray(record2)) return `Record ${index + 1} is not a record`;
    const item = record2;
    if (item.seq !== index + 1) return `Record ${index + 1} is out of sequence`;
    if (item.previousDigest !== previous) return `Record ${index + 1} does not link to the one before it`;
    previous = item.digest;
  }
  return null;
}
const decisionJournalV1Schema = strictObject({
  decisionsVersion: literal(SENSITIVE_DECISIONS_V1),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: sensitiveDecisionDigestSchema,
  records: array(sensitiveDecisionV1RecordSchema).max(SENSITIVE_DECISION_MAX_RECORDS)
}).superRefine((journal, ctx) => {
  const problem = decisionJournalStructureProblem(journal);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
});
const decisionJournalV2Schema = strictObject({
  decisionsVersion: literal(SENSITIVE_DECISIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: sensitiveDecisionDigestSchema,
  legacyHeaderPresent: boolean(),
  legacyRecordCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
  records: array(sensitiveDecisionRecordSchema).max(SENSITIVE_DECISION_MAX_RECORDS)
}).superRefine((journal, ctx) => {
  const problem = decisionJournalStructureProblem(journal);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
  if (!journal.legacyHeaderPresent && journal.legacyRecordCount !== 0 || journal.legacyRecordCount > journal.records.length)
    ctx.addIssue({ code: "custom", message: "Legacy generation count is invalid" });
  journal.records.forEach((record2, index) => {
    const legacy = index < journal.legacyRecordCount;
    if (!(legacy ? sensitiveDecisionV1RecordSchema : sensitiveDecisionV2RecordSchema).safeParse(record2).success)
      ctx.addIssue({ code: "custom", message: `Record ${index + 1} has the wrong generation shape` });
  });
});
union([decisionJournalV1Schema, decisionJournalV2Schema]);
const sensitiveDecisionEntrySchema = strictObject({
  rowId: sensitiveDecisionRowIdSchema,
  documentId: string().min(1).max(64),
  categoryId: string().min(1).max(32),
  risk: string().min(1).max(32),
  entityId: string().min(1).max(64).nullable(),
  placed: boolean(),
  state: _enum(SENSITIVE_DECISION_ROW_STATES),
  token: sensitiveDecisionTokenSchema.nullable(),
  seq: number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS).nullable(),
  actor: sensitiveDecisionActorSchema.nullable(),
  at: sensitiveDecisionAtSchema.nullable(),
  revokedSeq: number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS).nullable(),
  revisionCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS)
}).superRefine((entry, ctx) => {
  const settled = entry.state !== SENSITIVE_DECISION_UNDECIDED;
  const named = [entry.seq, entry.actor, entry.at].filter((value) => value !== null).length;
  if (named !== (settled ? 3 : 0))
    ctx.addIssue({ code: "custom", message: "The standing record and the state disagree" });
  if (entry.token !== null !== (entry.state === "confirm" || entry.state === "edit"))
    ctx.addIssue({ code: "custom", message: "A token is carried exactly by confirmed and edited rows" });
});
const sensitiveDecisionViewSchema = strictObject({
  decisionsVersion: _enum([SENSITIVE_DECISIONS_V1, SENSITIVE_DECISIONS_VERSION]),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: sensitiveDecisionDigestSchema,
  records: array(sensitiveDecisionRecordSchema),
  entries: array(sensitiveDecisionEntrySchema),
  stats: strictObject({
    rowCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    recordCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    undecidedCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    keptCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    settledCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    unplacedCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    unplacedSettledCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    revokedRecordCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    revisedRowCount: number().int().min(0).max(SENSITIVE_DECISION_MAX_RECORDS),
    byKind: record(string(), number().int().min(1).max(SENSITIVE_DECISION_MAX_RECORDS)),
    readyToPublish: boolean()
  })
}).superRefine((view, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const stats = view.stats;
  if (stats.rowCount !== view.entries.length) invalid("The row count disagrees with the entries");
  if (stats.recordCount !== view.records.length) invalid("The record count disagrees with the trail");
  const undecided = view.entries.filter((entry) => entry.state === SENSITIVE_DECISION_UNDECIDED).length;
  const kept = view.entries.filter((entry) => entry.state === SENSITIVE_DECISION_KEEP_KIND).length;
  if (stats.undecidedCount !== undecided) invalid("The undecided count disagrees with the entries");
  if (stats.keptCount !== kept) invalid("The kept count disagrees with the entries");
  if (stats.settledCount !== view.entries.length - undecided)
    invalid("The settled count disagrees with the entries");
  if (stats.readyToPublish !== (undecided === 0)) invalid("A case is ready exactly when nothing is undecided");
  const unplaced = view.entries.filter((entry) => !entry.placed).length;
  if (stats.unplacedCount !== unplaced) invalid("The unplaced count disagrees with the entries");
  if (stats.unplacedSettledCount !== view.entries.filter((entry) => !entry.placed && entry.state !== SENSITIVE_DECISION_UNDECIDED).length)
    invalid("The settled unplaced count disagrees with the entries");
  if (stats.revokedRecordCount !== view.records.filter((record2) => record2.kind === SENSITIVE_DECISION_REVOKE_KIND).length)
    invalid("The revoke count disagrees with the trail");
  if (stats.revisedRowCount !== view.entries.filter((entry) => entry.revisionCount > 1).length)
    invalid("The revised row count disagrees with the entries");
  const counted = {};
  for (const record2 of view.records) counted[record2.kind] = (counted[record2.kind] ?? 0) + 1;
  if (JSON.stringify(counted) !== JSON.stringify(stats.byKind)) invalid("The kind tally disagrees with the trail");
});
strictObject({
  schemaVersion: literal(1),
  decisionsVersion: literal(SENSITIVE_DECISIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  kinds: array(_enum(SENSITIVE_DECISION_KINDS)).min(1),
  settlingKinds: array(_enum(SENSITIVE_DECISION_SETTLING_KINDS)).min(1),
  keepKind: literal(SENSITIVE_DECISION_KEEP_KIND),
  revokeKind: literal(SENSITIVE_DECISION_REVOKE_KIND),
  undecided: literal(SENSITIVE_DECISION_UNDECIDED),
  rowStates: array(_enum(SENSITIVE_DECISION_ROW_STATES)).min(1),
  recordKeys: array(string().min(1)).min(1),
  journalKeys: array(string().min(1)).min(1),
  maxRecords: literal(SENSITIVE_DECISION_MAX_RECORDS),
  maxActor: literal(SENSITIVE_DECISION_MAX_ACTOR),
  maxSalt: literal(SENSITIVE_DECISION_MAX_SALT),
  maxDocuments: literal(SENSITIVE_DECISION_MAX_DOCUMENTS),
  // Both patterns are pinned as literals rather than checked for non-emptiness:
  // a schema that only asked "is this a string" would let the pin and the
  // validators drift apart while both still parsed.
  tokenPattern: literal("^【[^【】\\n\\u2028\\u2029]{1,20}\\d{1,6}】$"),
  atPattern: literal("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$"),
  codes: array(sensitiveDecisionCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.join() === right.join();
  if (!same(contract.kinds, SENSITIVE_DECISION_KINDS)) invalid("The pin disagrees about the acts");
  if (!same(contract.settlingKinds, SENSITIVE_DECISION_SETTLING_KINDS))
    invalid("The pin disagrees about which acts settle a row");
  if (contract.settlingKinds.includes(SENSITIVE_DECISION_REVOKE_KIND))
    invalid("A revoke settles nothing, so it cannot be a settling act");
  if (contract.kinds.includes(SENSITIVE_DECISION_UNDECIDED))
    invalid("Undecided is the absence of an act, not an act");
  if (!same(contract.rowStates, SENSITIVE_DECISION_ROW_STATES)) invalid("The pin disagrees about the row states");
  if (!same(contract.recordKeys, SENSITIVE_DECISION_RECORD_KEYS)) invalid("The pin omits a record key");
  if (!same(contract.journalKeys, SENSITIVE_DECISION_JOURNAL_KEYS)) invalid("The pin omits a journal key");
  if (!same(contract.codes, sensitiveDecisionCodeSchema.options)) invalid("The pin omits a refusal code");
});
({
  kinds: [...SENSITIVE_DECISION_KINDS],
  settlingKinds: [...SENSITIVE_DECISION_SETTLING_KINDS],
  rowStates: [...SENSITIVE_DECISION_ROW_STATES],
  recordKeys: [...SENSITIVE_DECISION_RECORD_KEYS],
  journalKeys: [...SENSITIVE_DECISION_JOURNAL_KEYS]
});
const SENSITIVE_BATCH_VERSION = "sensitive-batch-v1";
const SENSITIVE_BATCH_KINDS = ["merge", "replace"];
const SENSITIVE_BATCH_MERGE_KIND = "merge";
const SENSITIVE_BATCH_METHODS = ["confirm", "token"];
const SENSITIVE_BATCH_AXES = ["entity", "category", "document", "row", "risk"];
const SENSITIVE_BATCH_REQUEST_KEYS = ["kind", "method", "axis", "values", "token"];
const SENSITIVE_BATCH_RECORD_KEYS = [
  "seq",
  "batchId",
  "kind",
  "method",
  "axis",
  "values",
  "actor",
  "at",
  "affectedCount",
  "scopeDigest",
  "token",
  "decisionSeqFrom",
  "decisionSeqTo",
  "decisionDigest",
  "previousDigest",
  "digest"
];
const SENSITIVE_BATCH_JOURNAL_KEYS = [
  "batchVersion",
  "decisionsVersion",
  "resolutionVersion",
  "saltFingerprint",
  "records"
];
const SENSITIVE_BATCH_MAX_BATCHES = 2e4;
const SENSITIVE_BATCH_MAX_VALUES = 64;
const SENSITIVE_BATCH_MAX_VALUE_LENGTH = 128;
const SENSITIVE_BATCH_MAX_ACTOR = 64;
const SENSITIVE_BATCH_MAX_SALT = 256;
const sensitiveBatchMessages = Object.freeze({
  SENSITIVE_BATCH_INPUT_INVALID: "The batch, its selector, its actor or its time is not usable",
  SENSITIVE_BATCH_KIND_INVALID: "The act or the method is unknown",
  SENSITIVE_BATCH_AXIS_INVALID: "The selector names an axis this case cannot be selected by",
  SENSITIVE_BATCH_TARGET_UNKNOWN: "The selector names something this case does not have",
  SENSITIVE_BATCH_SELECTION_EMPTY: "The selector is well formed but no occurrence is at it",
  SENSITIVE_BATCH_MERGE_INCOMPLETE: "A merge needs two distinct entities and one shared token",
  SENSITIVE_BATCH_TOKEN_INVALID: "The replacement token is not a token",
  SENSITIVE_BATCH_UNPLACED_SELECTED: "An occurrence with no suggested token cannot be confirmed",
  SENSITIVE_BATCH_CONFLICT: "One entity may not carry two tokens, nor two entities share one",
  SENSITIVE_BATCH_NO_EFFECT: "Every selected occurrence already carries what the act would apply",
  SENSITIVE_BATCH_SCOPE_STALE: "The occurrences this act would change are not the ones that were shown",
  SENSITIVE_BATCH_JOURNAL_TAMPERED: "The ledger does not hold together, so nothing in it can be relied on"
});
const sensitiveBatchCodeSchema = _enum(
  Object.keys(sensitiveBatchMessages)
);
const sensitiveBatchDigestSchema = string().regex(/^[a-f0-9]{64}$/);
const sensitiveBatchActorSchema = string().min(1).max(SENSITIVE_BATCH_MAX_ACTOR).regex(/^[^\u0000-\u001f\u007f\u2028\u2029]+$/);
const sensitiveBatchAtSchema = string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/);
const sensitiveBatchTokenSchema = string().min(3).max(40).regex(/^【[^【】\n\u2028\u2029]{1,20}\d{1,6}】$/);
const sensitiveBatchIdSchema = string().regex(/^batch-\d{6}$/);
const sensitiveBatchValueSchema = string().min(1).max(SENSITIVE_BATCH_MAX_VALUE_LENGTH);
const sensitiveBatchRequestSchema = strictObject({
  kind: _enum(SENSITIVE_BATCH_KINDS),
  method: _enum(SENSITIVE_BATCH_METHODS),
  axis: _enum(SENSITIVE_BATCH_AXES),
  values: array(sensitiveBatchValueSchema).min(1).max(SENSITIVE_BATCH_MAX_VALUES),
  token: sensitiveBatchTokenSchema.nullable()
}).superRefine((request, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (new Set(request.values).size !== request.values.length)
    invalid("A repeated value is not a way of saying it once");
  if (request.method === "token" !== (request.token !== null))
    invalid("A named token is carried exactly by the method that names one");
  if (request.kind === SENSITIVE_BATCH_MERGE_KIND && (request.axis !== "entity" || request.values.length !== 2 || request.method !== "token"))
    invalid("A merge needs two distinct entities and one shared token");
});
const sensitiveBatchRecordSchema = strictObject({
  seq: number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  batchId: sensitiveBatchIdSchema,
  kind: _enum(SENSITIVE_BATCH_KINDS),
  method: _enum(SENSITIVE_BATCH_METHODS),
  axis: _enum(SENSITIVE_BATCH_AXES),
  values: array(sensitiveBatchValueSchema).min(1).max(SENSITIVE_BATCH_MAX_VALUES),
  actor: sensitiveBatchActorSchema,
  at: sensitiveBatchAtSchema,
  // A recorded batch always changed something: an act that changed nothing is
  // refused when it is asked for, so a ledger entry claiming zero is a record of
  // something that could not have happened.
  affectedCount: number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  scopeDigest: sensitiveBatchDigestSchema,
  token: sensitiveBatchTokenSchema.nullable(),
  decisionSeqFrom: number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  decisionSeqTo: number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  decisionDigest: sensitiveBatchDigestSchema,
  previousDigest: sensitiveBatchDigestSchema.nullable(),
  digest: sensitiveBatchDigestSchema
}).superRefine((record2, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (record2.method === "token" !== (record2.token !== null))
    invalid("A named token is carried exactly by the method that names one");
  if (new Set(record2.values).size !== record2.values.length)
    invalid("A repeated value is not a way of saying it once");
  if (record2.kind === SENSITIVE_BATCH_MERGE_KIND && (record2.axis !== "entity" || record2.values.length !== 2 || record2.method !== "token"))
    invalid("A merge needs two distinct entities and one shared token");
  if (record2.batchId !== `batch-${String(record2.seq).padStart(6, "0")}`)
    invalid("A batch is named by its place in the ledger");
  if (record2.decisionSeqTo !== record2.decisionSeqFrom + record2.affectedCount - 1)
    invalid("The decision window does not match the number of occurrences changed");
});
function batchLedgerStructureProblem(ledger) {
  if (typeof ledger !== "object" || ledger === null || Array.isArray(ledger)) return "The ledger is not a record";
  const entry = ledger;
  if (SENSITIVE_BATCH_JOURNAL_KEYS.some((key) => !(key in entry)) || Object.keys(entry).length !== SENSITIVE_BATCH_JOURNAL_KEYS.length)
    return "The ledger does not carry exactly its own keys";
  const records = entry.records;
  if (!Array.isArray(records)) return "The records are not a list";
  if (records.length > SENSITIVE_BATCH_MAX_BATCHES) return "The ledger is longer than a case may hold";
  let previous = null;
  for (let index = 0; index < records.length; index += 1) {
    const record2 = records[index];
    if (typeof record2 !== "object" || record2 === null || Array.isArray(record2))
      return `Batch ${index + 1} is not a record`;
    const item = record2;
    if (item.seq !== index + 1) return `Batch ${index + 1} is out of sequence`;
    if (item.previousDigest !== previous) return `Batch ${index + 1} does not link to the one before it`;
    previous = item.digest;
  }
  return null;
}
strictObject({
  batchVersion: literal(SENSITIVE_BATCH_VERSION),
  decisionsVersion: _enum([SENSITIVE_DECISIONS_V1, SENSITIVE_DECISIONS_VERSION]),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: sensitiveBatchDigestSchema,
  records: array(sensitiveBatchRecordSchema).max(SENSITIVE_BATCH_MAX_BATCHES)
}).superRefine((ledger, ctx) => {
  const problem = batchLedgerStructureProblem(ledger);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
});
const sensitiveBatchItemSchema = strictObject({
  rowId: string().min(1).max(80),
  documentId: string().min(1).max(64),
  categoryId: string().min(1).max(32),
  entityId: string().min(1).max(64).nullable(),
  risk: _enum(SENSITIVE_REVIEW_RISKS),
  start: number().int().min(0),
  end: number().int().min(1),
  stateBefore: string().min(1).max(32),
  tokenBefore: sensitiveBatchTokenSchema.nullable(),
  nextKind: _enum(["confirm", "edit"]),
  nextToken: sensitiveBatchTokenSchema,
  valueDigest: sensitiveBatchDigestSchema,
  contextDigest: sensitiveBatchDigestSchema
});
const sensitiveBatchPlanSchema = strictObject({
  batchVersion: literal(SENSITIVE_BATCH_VERSION),
  kind: _enum(SENSITIVE_BATCH_KINDS),
  method: _enum(SENSITIVE_BATCH_METHODS),
  axis: _enum(SENSITIVE_BATCH_AXES),
  values: array(sensitiveBatchValueSchema).min(1),
  token: sensitiveBatchTokenSchema.nullable(),
  merges: record(string().min(1), string().min(1)),
  affected: array(sensitiveBatchItemSchema),
  unchanged: array(sensitiveBatchItemSchema.extend({ reason: literal("already-in-force") })),
  scopeDigest: sensitiveBatchDigestSchema,
  affectedCount: number().int().min(0).max(SENSITIVE_BATCH_MAX_BATCHES),
  unchangedCount: number().int().min(0).max(SENSITIVE_BATCH_MAX_BATCHES),
  selectedCount: number().int().min(1).max(SENSITIVE_BATCH_MAX_BATCHES),
  documents: array(string().min(1)),
  categories: array(string().min(1)),
  entities: array(string().min(1)),
  spans: array(tuple([string().min(1), number().int(), number().int()])),
  stateBefore: _enum(["ready", "blocked"]),
  readyAfter: boolean(),
  undecidedBefore: number().int().min(0).max(SENSITIVE_BATCH_MAX_BATCHES),
  undecidedAfter: number().int().min(0).max(SENSITIVE_BATCH_MAX_BATCHES)
}).superRefine((plan, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (plan.affectedCount !== plan.affected.length) invalid("The affected count disagrees with the enumeration");
  if (plan.unchangedCount !== plan.unchanged.length) invalid("The unchanged count disagrees with the enumeration");
  if (plan.selectedCount !== plan.affectedCount + plan.unchangedCount)
    invalid("What matched is what changes plus what is already in force");
  if (plan.undecidedAfter > plan.undecidedBefore || plan.readyAfter !== (plan.undecidedAfter === 0))
    invalid("A case is ready exactly when nothing is undecided, and a batch settles rows rather than opening them");
});
strictObject({
  schemaVersion: literal(1),
  batchVersion: literal(SENSITIVE_BATCH_VERSION),
  decisionsVersion: literal(SENSITIVE_DECISIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  kinds: array(_enum(SENSITIVE_BATCH_KINDS)).min(1),
  methods: array(_enum(SENSITIVE_BATCH_METHODS)).min(1),
  axes: array(_enum(SENSITIVE_BATCH_AXES)).min(1),
  // The two acts are validated as an enum and then required to be *different
  // words* by the refinement below, rather than each by its own literal: a
  // literal pair makes the comparison unreachable at the type level, so the rule
  // would be a comment wearing a condition's clothes.  The accepted set is the
  // same either way - `merge` for one, `replace` for the other - but here the
  // "two words" rule is the thing that actually refuses it.
  mergeKind: _enum(SENSITIVE_BATCH_KINDS),
  replaceKind: _enum(SENSITIVE_BATCH_KINDS),
  confirmMethod: literal("confirm"),
  tokenMethod: literal("token"),
  requestKeys: array(string().min(1)).min(1),
  recordKeys: array(string().min(1)).min(1),
  journalKeys: array(string().min(1)).min(1),
  maxBatches: literal(SENSITIVE_BATCH_MAX_BATCHES),
  maxValues: literal(SENSITIVE_BATCH_MAX_VALUES),
  maxValueLength: literal(SENSITIVE_BATCH_MAX_VALUE_LENGTH),
  maxActor: literal(SENSITIVE_BATCH_MAX_ACTOR),
  maxSalt: literal(SENSITIVE_BATCH_MAX_SALT),
  // The patterns are pinned as literals rather than checked for non-emptiness: a
  // schema that only asked "is this a string" would let the pin and the
  // validators drift apart while both still parsed.
  tokenPattern: literal("^【[^【】\\n\\u2028\\u2029]{1,20}\\d{1,6}】$"),
  atPattern: literal("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$"),
  batchIdPattern: literal("^batch-\\d{6}$"),
  codes: array(sensitiveBatchCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.join() === right.join();
  if (!same(contract.kinds, SENSITIVE_BATCH_KINDS)) invalid("The pin disagrees about the acts");
  if (!same(contract.methods, SENSITIVE_BATCH_METHODS)) invalid("The pin disagrees about the methods");
  if (!same(contract.axes, SENSITIVE_BATCH_AXES)) invalid("The pin disagrees about the axes");
  if (!same(contract.requestKeys, SENSITIVE_BATCH_REQUEST_KEYS)) invalid("The pin omits a request key");
  if (!same(contract.recordKeys, SENSITIVE_BATCH_RECORD_KEYS)) invalid("The pin omits a record key");
  if (!same(contract.journalKeys, SENSITIVE_BATCH_JOURNAL_KEYS)) invalid("The pin omits a ledger key");
  if (!same(contract.codes, sensitiveBatchCodeSchema.options)) invalid("The pin omits a refusal code");
  if (contract.mergeKind === contract.replaceKind) invalid("The two acts must be two words");
});
({
  kinds: [...SENSITIVE_BATCH_KINDS],
  methods: [...SENSITIVE_BATCH_METHODS],
  axes: [...SENSITIVE_BATCH_AXES],
  requestKeys: [...SENSITIVE_BATCH_REQUEST_KEYS],
  recordKeys: [...SENSITIVE_BATCH_RECORD_KEYS],
  journalKeys: [...SENSITIVE_BATCH_JOURNAL_KEYS]
});
const SENSITIVE_PREVIEW_VERSION = "sensitive-preview-v1";
const SENSITIVE_PREVIEW_AUDIENCES = ["internal", "agent"];
const SENSITIVE_PREVIEW_PANE_IDS = ["findings", "source", "redacted"];
const SENSITIVE_PREVIEW_PANE_AUDIENCES = {
  findings: "internal",
  source: "internal",
  redacted: "agent"
};
const SENSITIVE_PREVIEW_AGENT_PANE = "redacted";
const SENSITIVE_PREVIEW_READING_PANES = ["source", "redacted"];
const SENSITIVE_PREVIEW_LAYOUT_NAMES = ["full", "focused"];
const SENSITIVE_PREVIEW_LAYOUT_PANES = {
  full: ["findings", "source", "redacted"],
  focused: ["source", "redacted"]
};
const SENSITIVE_PREVIEW_DEFAULT_LAYOUT = "full";
const SENSITIVE_PREVIEW_MAX_DOCUMENTS = 64;
const SENSITIVE_PREVIEW_MAX_OCCURRENCES = 2e4;
const SENSITIVE_PREVIEW_MAX_TEXT = 1e6;
const sensitivePreviewMessages = Object.freeze({
  SENSITIVE_PREVIEW_INPUT_INVALID: "预览输入无效（回执不可读、原文与回执不符，或文本使用了本层不支持的字符），未生成预览。",
  SENSITIVE_PREVIEW_LAYOUT_INVALID: "预览版式无效（未知版式），未生成预览。",
  SENSITIVE_PREVIEW_DOCUMENT_UNKNOWN: "预览指向本案不存在的材料，拒绝按残缺的材料作答。",
  SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE: "Agent 内容不可预览：本案仍有未定论的发现，发布稿会保留原文，因此该栏不显示任何内容。"
});
const sensitivePreviewCodeSchema = _enum(Object.keys(sensitivePreviewMessages));
const rowIdSchema$1 = string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const mentionIdSchema = string().min(3).max(80).regex(/^[A-Za-z0-9_-]+:\d+$/);
const documentIdSchema$2 = string().min(1).max(64).regex(/^[A-Za-z0-9_.-]{1,64}$/);
const tokenSchema$1 = string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/);
const offsetSchema$3 = number().int().min(0).max(SENSITIVE_PREVIEW_MAX_TEXT);
const sensitivePreviewLayoutSchema = _enum(SENSITIVE_PREVIEW_LAYOUT_NAMES);
const sensitivePreviewOccurrenceSchema = strictObject({
  rowId: rowIdSchema$1,
  mentionId: mentionIdSchema,
  categoryId: sensitiveCategoryIdSchema,
  risk: sensitiveReviewRiskSchema,
  text: unicodeScalarTextSchema(1, SENSITIVE_PREVIEW_MAX_TEXT),
  // `null` while the engine has no token for this occurrence, which is exactly
  // what makes the Agent side unpublishable.
  token: tokenSchema$1.nullable(),
  start: offsetSchema$3,
  end: offsetSchema$3
}).superRefine((occurrence, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (occurrence.end <= occurrence.start) invalid("An occurrence span must be non-empty");
  if (occurrence.end - occurrence.start !== unicodeCodePointLength(occurrence.text))
    invalid("An occurrence span disagrees with the value it covers");
});
const sensitivePreviewSourceSchema = strictObject({
  text: unicodeScalarTextSchema(1, SENSITIVE_PREVIEW_MAX_TEXT),
  length: number().int().min(1).max(SENSITIVE_PREVIEW_MAX_TEXT),
  occurrences: array(sensitivePreviewOccurrenceSchema).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES)
}).superRefine((source, ctx) => {
  if (source.length !== unicodeCodePointLength(source.text))
    ctx.addIssue({ code: "custom", message: "The source length disagrees with its text" });
});
const sensitivePreviewSpanSchema = strictObject({
  rowId: rowIdSchema$1,
  start: offsetSchema$3,
  end: offsetSchema$3
}).superRefine((span, ctx) => {
  if (span.end <= span.start)
    ctx.addIssue({ code: "custom", message: "An Agent span must be non-empty" });
});
const sensitivePreviewAgentSchema = strictObject({
  text: unicodeScalarTextSchema(1, SENSITIVE_PREVIEW_MAX_TEXT),
  length: number().int().min(1).max(SENSITIVE_PREVIEW_MAX_TEXT),
  spans: array(sensitivePreviewSpanSchema).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES)
}).superRefine((agent, ctx) => {
  if (agent.length !== unicodeCodePointLength(agent.text))
    ctx.addIssue({ code: "custom", message: "The Agent length disagrees with its text" });
});
const sensitivePreviewDocumentSchema = strictObject({
  documentId: documentIdSchema$2,
  source: sensitivePreviewSourceSchema,
  agent: sensitivePreviewAgentSchema.nullable()
}).superRefine((document, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const source = document.source;
  const sourcePoints = unicodeCodePoints(source.text);
  const occurrences = source.occurrences;
  let previousEnd = 0;
  for (const occurrence of occurrences) {
    if (occurrence.start < previousEnd) invalid("Two occurrences overlap or are out of order");
    if (occurrence.end > source.length) invalid("An occurrence runs past the end of the source text");
    previousEnd = occurrence.end;
  }
  const agent = document.agent;
  if (agent === null) return;
  const agentPoints = unicodeCodePoints(agent.text);
  if (agent.spans.length !== occurrences.length)
    invalid("The two panes do not describe the same number of occurrences");
  let sourceCursor = 0;
  let agentCursor = 0;
  for (let index = 0; index < occurrences.length; index += 1) {
    const occurrence = occurrences[index];
    const span = agent.spans[index];
    if (span === void 0) {
      invalid("The Agent side is missing an occurrence");
      return;
    }
    if (span.rowId !== occurrence.rowId) invalid("The two panes name different occurrences");
    if (occurrence.token === null) invalid("A published preview carries an occurrence with no token");
    else if (agentPoints.slice(span.start, span.end).join("") !== occurrence.token)
      invalid("An Agent span does not hold the token it claims to");
    if (sourcePoints.slice(sourceCursor, occurrence.start).join("") !== agentPoints.slice(agentCursor, span.start).join(""))
      invalid("The text the redaction did not touch differs between the two panes");
    sourceCursor = occurrence.end;
    agentCursor = span.end;
  }
  if (sourcePoints.slice(sourceCursor).join("") !== agentPoints.slice(agentCursor).join(""))
    invalid("The trailing text differs between the two panes");
});
const sensitivePreviewPaneSchema = strictObject({
  paneId: _enum(SENSITIVE_PREVIEW_PANE_IDS),
  audience: _enum(SENSITIVE_PREVIEW_AUDIENCES),
  title: string().min(1).max(64),
  state: _enum(["rendered", "refused"]),
  refusalCode: sensitivePreviewCodeSchema.nullable(),
  blockingRowIds: array(rowIdSchema$1).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES)
}).superRefine((pane, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (pane.audience !== SENSITIVE_PREVIEW_PANE_AUDIENCES[pane.paneId])
    invalid("A pane declares an audience its own identity does not have");
  if (pane.state === "refused" !== (pane.refusalCode !== null))
    invalid("A pane must either render or refuse by name, not both and not neither");
  if (pane.state === "refused" && pane.paneId !== SENSITIVE_PREVIEW_AGENT_PANE)
    invalid("Only the Agent pane may refuse: the internal side always renders");
  if (pane.state === "rendered" && pane.blockingRowIds.length)
    invalid("A rendered pane cannot be blocked by anything");
  if (pane.paneId !== SENSITIVE_PREVIEW_AGENT_PANE && pane.blockingRowIds.length)
    invalid("Only the Agent pane names the occurrences that block it");
});
const sensitivePreviewSchema = strictObject({
  previewVersion: literal(SENSITIVE_PREVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  layout: sensitivePreviewLayoutSchema,
  columns: number().int().min(2).max(3),
  publishable: boolean(),
  panes: array(sensitivePreviewPaneSchema).min(2).max(3),
  documents: array(sensitivePreviewDocumentSchema).min(1).max(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
  stats: strictObject({
    documentCount: number().int().min(1).max(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
    documentWithOccurrencesCount: number().int().min(0).max(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
    occurrenceCount: number().int().min(0).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
    placedCount: number().int().min(0).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
    blockingCount: number().int().min(0).max(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
    agentDocumentCount: number().int().min(0).max(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
    substitutedCharacterCount: number().int().min(0).max(SENSITIVE_PREVIEW_MAX_TEXT)
  })
}).superRefine((preview, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const panes = preview.panes;
  const expected = SENSITIVE_PREVIEW_LAYOUT_PANES[preview.layout];
  if (panes.length !== expected.length || panes.some((pane, index) => pane.paneId !== expected[index]))
    invalid("The panes are not the layout that was asked for");
  if (preview.columns !== panes.length) invalid("The column count disagrees with the panes");
  const agents = panes.filter((pane) => pane.audience === "agent");
  if (agents.length !== 1 || panes[panes.length - 1] !== agents[0]) {
    invalid("There must be exactly one Agent pane, and it must be the last");
    return;
  }
  for (const pane of SENSITIVE_PREVIEW_READING_PANES)
    if (!panes.some((entry) => entry.paneId === pane)) invalid("A layout dropped a reading pane");
  const agentPane = agents[0];
  if (preview.publishable !== (agentPane.state === "rendered"))
    invalid("The Agent pane renders exactly when the case can be published");
  if (preview.documents.some((document) => document.agent !== null !== preview.publishable))
    invalid("A document carries an Agent side exactly when the case can be published");
  let occurrences = 0;
  let placed = 0;
  let substituted = 0;
  const blocking = [];
  for (const document of preview.documents) {
    occurrences += document.source.occurrences.length;
    if (document.source.occurrences.length) placed += 1;
    for (const occurrence of document.source.occurrences) {
      if (occurrence.token === null) blocking.push(occurrence.rowId);
      else if (preview.publishable) substituted += unicodeCodePointLength(occurrence.text);
    }
  }
  const stats = preview.stats;
  if (stats.documentCount !== preview.documents.length) invalid("The document count disagrees with the documents");
  if (stats.documentWithOccurrencesCount !== placed)
    invalid("The count of documents with findings disagrees with the documents");
  if (stats.occurrenceCount !== occurrences) invalid("The occurrence count disagrees with the documents");
  if (stats.substitutedCharacterCount !== substituted)
    invalid("The substituted character count disagrees with the documents");
  if (!preview.publishable && stats.substitutedCharacterCount !== 0)
    invalid("A case with no Agent side cannot report substituted characters");
  if (stats.blockingCount !== blocking.length) invalid("The blocking count disagrees with the documents");
  if (stats.agentDocumentCount !== (preview.publishable ? preview.documents.length : 0))
    invalid("The Agent document count disagrees with the Agent side");
  if (stats.placedCount !== occurrences - blocking.length)
    invalid("The placed count disagrees with the documents");
  if (agentPane.state === "refused" && agentPane.blockingRowIds.join() !== blocking.join())
    invalid("The refused pane does not name the occurrences that block it");
  if (agentPane.state === "rendered" && blocking.length)
    invalid("A published preview has an occurrence with no token");
});
strictObject({
  schemaVersion: literal(1),
  previewVersion: literal(SENSITIVE_PREVIEW_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  audiences: array(_enum(SENSITIVE_PREVIEW_AUDIENCES)).min(1),
  paneIds: array(_enum(SENSITIVE_PREVIEW_PANE_IDS)).min(1),
  paneAudiences: array(strictObject({
    paneId: _enum(SENSITIVE_PREVIEW_PANE_IDS),
    audience: _enum(SENSITIVE_PREVIEW_AUDIENCES)
  })).min(1),
  layouts: array(strictObject({
    layout: sensitivePreviewLayoutSchema,
    paneIds: array(_enum(SENSITIVE_PREVIEW_PANE_IDS)).min(1)
  })).min(1),
  defaultLayout: sensitivePreviewLayoutSchema,
  agentPaneId: _enum(SENSITIVE_PREVIEW_PANE_IDS),
  readingPaneIds: array(_enum(SENSITIVE_PREVIEW_PANE_IDS)).min(1),
  maxDocuments: literal(SENSITIVE_PREVIEW_MAX_DOCUMENTS),
  maxOccurrences: literal(SENSITIVE_PREVIEW_MAX_OCCURRENCES),
  codes: array(sensitivePreviewCodeSchema).min(1),
  categoryIds: array(sensitiveCategoryIdSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.join() === right.join();
  if (!same(contract.audiences, SENSITIVE_PREVIEW_AUDIENCES)) invalid("The pin disagrees about the audiences");
  if (!same(contract.paneIds, SENSITIVE_PREVIEW_PANE_IDS)) invalid("The pin omits a pane");
  const declared = Object.fromEntries(contract.paneAudiences.map((entry) => [entry.paneId, entry.audience]));
  for (const paneId of SENSITIVE_PREVIEW_PANE_IDS)
    if (declared[paneId] !== SENSITIVE_PREVIEW_PANE_AUDIENCES[paneId])
      invalid(`The pin misplaces the boundary on the ${paneId} pane`);
  if (contract.paneAudiences.length !== SENSITIVE_PREVIEW_PANE_IDS.length)
    invalid("The pin lists a pane audience twice");
  if (SENSITIVE_PREVIEW_PANE_AUDIENCES[contract.agentPaneId] !== "agent")
    invalid("The pin names a pane that is not the Agent one");
  for (const entry of contract.layouts) {
    if (!same(entry.paneIds, SENSITIVE_PREVIEW_LAYOUT_PANES[entry.layout]))
      invalid(`The pin disagrees about the ${entry.layout} layout`);
    for (const pane of SENSITIVE_PREVIEW_READING_PANES)
      if (!entry.paneIds.includes(pane)) invalid(`The pin drops a reading pane from ${entry.layout}`);
  }
  if (contract.layouts.length !== SENSITIVE_PREVIEW_LAYOUT_NAMES.length)
    invalid("The pin omits a layout");
  if (!SENSITIVE_PREVIEW_LAYOUT_NAMES.includes(contract.defaultLayout))
    invalid("The pin names a default layout that does not exist");
  if (!same(contract.readingPaneIds, SENSITIVE_PREVIEW_READING_PANES))
    invalid("The pin disagrees about the reading panes");
  if (!same(contract.codes, sensitivePreviewCodeSchema.options)) invalid("The pin omits a refusal code");
  if (contract.categoryIds.length === 0) invalid("The pin omits the categories");
});
({
  audiences: [...SENSITIVE_PREVIEW_AUDIENCES],
  paneIds: [...SENSITIVE_PREVIEW_PANE_IDS],
  paneAudiences: SENSITIVE_PREVIEW_PANE_IDS.map((paneId) => ({
    paneId,
    audience: SENSITIVE_PREVIEW_PANE_AUDIENCES[paneId]
  })),
  layouts: SENSITIVE_PREVIEW_LAYOUT_NAMES.map((layout) => ({
    layout,
    paneIds: [...SENSITIVE_PREVIEW_LAYOUT_PANES[layout]]
  })),
  readingPaneIds: [...SENSITIVE_PREVIEW_READING_PANES],
  // The catalogue is read from the shared sensitive contract so this pin cannot
  // go stale about which categories a case can carry.
  categoryIds: [...sensitiveCategoryIdSchema.options]
});
const SENSITIVE_MANUAL_VERSION = "sensitive-manual-v1";
const SENSITIVE_MANUAL_SCOPES = ["this-occurrence", "from-here-on", "every-material"];
const SENSITIVE_MANUAL_SCOPE_LABELS = Object.freeze({ "this-occurrence": "仅本处", "from-here-on": "当前位置及后文", "every-material": "全部材料" });
const SENSITIVE_MANUAL_THIS_SCOPE = "this-occurrence";
const SENSITIVE_MANUAL_AFTER_SCOPE = "from-here-on";
const SENSITIVE_MANUAL_ALL_SCOPE = "every-material";
const SENSITIVE_MANUAL_RECORD_KINDS = ["add", "revoke"];
const SENSITIVE_MANUAL_ADD_KIND = "add";
const SENSITIVE_MANUAL_REVOKE_KIND = "revoke";
const SENSITIVE_MANUAL_MAX_RULES = 2e3;
const SENSITIVE_MANUAL_MAX_HITS_PER_RULE = 2e3;
const SENSITIVE_MANUAL_MAX_SELECTION_LENGTH = 200;
const SENSITIVE_MANUAL_MAX_DOCUMENTS = 64;
const SENSITIVE_MANUAL_MAX_ACTOR = 64;
const SENSITIVE_MANUAL_MAX_SALT = 256;
const SENSITIVE_MANUAL_MAX_TEXT = 1e6;
const SENSITIVE_MANUAL_TOKEN_PATTERN = "^【[^【】\\n\\u2028\\u2029]{1,20}\\d{1,6}】$";
const SENSITIVE_MANUAL_AT_PATTERN = "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$";
const SENSITIVE_MANUAL_RULE_ID_PATTERN = "^rule-\\d{6}$";
const sensitiveManualMessages = Object.freeze({
  SENSITIVE_MANUAL_INPUT_INVALID: "手工选词请求的形状不对",
  SENSITIVE_MANUAL_SCOPE_INVALID: "作用范围不是三种之一",
  SENSITIVE_MANUAL_CATEGORY_INVALID: "这个类别没有对应的识别规则",
  SENSITIVE_MANUAL_DOCUMENT_UNKNOWN: "选区所在的材料不属于本案",
  SENSITIVE_MANUAL_SELECTION_INVALID: "选区为空、越界、过长，或起止落在换行上",
  SENSITIVE_MANUAL_TOKEN_INVALID: "代称不是「【标签＋序号】」的形状",
  SENSITIVE_MANUAL_TOKEN_TAKEN: "这个代称已经代表另一个值",
  SENSITIVE_MANUAL_ENTITY_PARTIAL: "命中只盖住了既有实体的一部分——只遮一半，剩下的仍是那个值",
  SENSITIVE_MANUAL_RULE_OVERLAP: "两条规则覆盖了同一段文字",
  SENSITIVE_MANUAL_HITS_OVERLAP: "同一条规则的命中互相重叠：这个词出现在它自己里面，先拼接哪一处不可发明",
  SENSITIVE_MANUAL_RULE_UNKNOWN: "规则点名的材料不属于本案",
  SENSITIVE_MANUAL_RULE_STALE: "规则记录的坐标或命中与现在的材料不符——这条规则被挪到了别的字上",
  SENSITIVE_MANUAL_REVOKE_STALE: "撤销的是一条已经不在效的规则",
  SENSITIVE_MANUAL_HIT_NOT_REPLACED: "命中说这些字没了，草稿里还看得见",
  SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED: "改动了两条命中之间的文字",
  SENSITIVE_MANUAL_JOURNAL_TAMPERED: "日记的结构或前后链接不成立"
});
const SENSITIVE_MANUAL_GUARD_CODES = [
  "SENSITIVE_MANUAL_HIT_NOT_REPLACED",
  "SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED"
];
const sensitiveManualCodeSchema = _enum(
  Object.keys(sensitiveManualMessages)
);
const sensitiveManualScopeSchema = _enum(SENSITIVE_MANUAL_SCOPES);
const sensitiveManualRecordKindSchema = _enum(SENSITIVE_MANUAL_RECORD_KINDS);
const shas$3 = string().regex(/^[a-f0-9]{64}$/);
const textSchema = unicodeScalarTextSchema(1, SENSITIVE_MANUAL_MAX_TEXT);
const offsetSchema$2 = number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT);
const pageNumberSchema = number().int().min(1).max(20);
const rowIdSchema = string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const documentIdSchema$1 = string().min(1).max(64);
const tokenSchema = string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/);
const actorSchema = string().min(1).max(SENSITIVE_MANUAL_MAX_ACTOR).regex(/^[^\u0000-\u001f\u007f\u2028\u2029]{1,64}$/);
const atSchema = string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/);
const ruleIdSchema = string().regex(/^rule-\d{6}$/);
const categorySchema = sensitiveCategoryIdSchema;
const requestShape = {
  documentId: documentIdSchema$1,
  start: offsetSchema$2,
  end: offsetSchema$2,
  categoryId: categorySchema,
  scope: sensitiveManualScopeSchema,
  token: tokenSchema.nullable()
};
const SENSITIVE_MANUAL_REQUEST_KEYS = Object.keys(requestShape);
const sensitiveManualRequestSchema = strictObject(requestShape);
const paragraphShape = {
  index: number().int().min(0).max(2e4),
  textStart: offsetSchema$2,
  length: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT)
};
const SENSITIVE_MANUAL_PARAGRAPH_KEYS = Object.keys(paragraphShape);
const sensitiveManualParagraphSchema = strictObject(paragraphShape);
const pageShape = { page: pageNumberSchema, start: offsetSchema$2, end: offsetSchema$2 };
const SENSITIVE_MANUAL_PAGE_KEYS = Object.keys(pageShape);
const sensitiveManualPageSchema = strictObject(pageShape);
const segmentShape = {
  paragraphIndex: number().int().min(0).max(2e4),
  start: offsetSchema$2,
  end: offsetSchema$2
};
const SENSITIVE_MANUAL_SEGMENT_KEYS = Object.keys(segmentShape);
const sensitiveManualSegmentSchema = strictObject(segmentShape);
const selectionShape = {
  documentId: documentIdSchema$1,
  start: offsetSchema$2,
  end: offsetSchema$2,
  text: textSchema,
  length: number().int().min(1).max(SENSITIVE_MANUAL_MAX_SELECTION_LENGTH),
  paragraphCount: number().int().min(1).max(2e4),
  pages: array(pageNumberSchema).max(20)
};
const SENSITIVE_MANUAL_SELECTION_KEYS = Object.keys(selectionShape);
const sensitiveManualSelectionSchema = strictObject(selectionShape);
const tokenFieldShape = {
  categoryId: categorySchema,
  suggested: tokenSchema,
  suggestedFrom: _enum(["existing", "minted"]),
  effective: tokenSchema,
  source: _enum(["existing", "minted", "lawyer"])
};
const SENSITIVE_MANUAL_TOKEN_KEYS = Object.keys(tokenFieldShape);
const sensitiveManualTokenFieldSchema = strictObject(tokenFieldShape).superRefine((token, ctx) => {
  if (token.source !== "lawyer" && token.source !== token.suggestedFrom)
    ctx.addIssue({ code: "custom", message: "A token is either the lawyer's or the one that was suggested" });
});
const hitShape$1 = {
  documentId: documentIdSchema$1,
  start: offsetSchema$2,
  end: offsetSchema$2,
  text: textSchema,
  pages: array(pageNumberSchema).max(20),
  firstParagraph: number().int().min(0).max(2e4),
  lastParagraph: number().int().min(0).max(2e4),
  segments: array(sensitiveManualSegmentSchema).min(1).max(2e4)
};
const SENSITIVE_MANUAL_HIT_KEYS = Object.keys(hitShape$1);
const sensitiveManualHitSchema = strictObject(hitShape$1);
const subsumedShape = {
  documentId: documentIdSchema$1,
  rowId: rowIdSchema,
  start: offsetSchema$2,
  end: offsetSchema$2
};
const SENSITIVE_MANUAL_SUBSUMED_KEYS = Object.keys(subsumedShape);
const sensitiveManualSubsumedSchema = strictObject(subsumedShape);
const materialShape$1 = {
  documentId: documentIdSchema$1,
  text: textSchema,
  paragraphs: array(sensitiveManualParagraphSchema).min(1).max(2e4),
  pages: array(sensitiveManualPageSchema).min(1).max(20).nullable(),
  hits: array(sensitiveManualHitSchema).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE)
};
const SENSITIVE_MANUAL_MATERIAL_KEYS = Object.keys(materialShape$1);
const sensitiveManualMaterialSchema = strictObject(materialShape$1);
const byMaterialShape = {
  documentId: documentIdSchema$1,
  hitCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  redactedCharacterCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT)
};
const SENSITIVE_MANUAL_BY_MATERIAL_KEYS = Object.keys(byMaterialShape);
const sensitiveManualByMaterialSchema = strictObject(byMaterialShape);
const planStatsShape = {
  caseMaterialCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  affectedMaterialCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  paragraphCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS * 2e4),
  hitCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  crossMaterial: boolean(),
  crossMaterialHitCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  subsumedRowCount: number().int().min(0).max(2e4),
  selectionLength: number().int().min(1).max(SENSITIVE_MANUAL_MAX_SELECTION_LENGTH),
  redactedCharacterCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_TEXT)
};
const SENSITIVE_MANUAL_PLAN_STATS_KEYS = Object.keys(planStatsShape);
const sensitiveManualPlanStatsSchema = strictObject(planStatsShape);
const planShape = {
  manualVersion: literal(SENSITIVE_MANUAL_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  scope: sensitiveManualScopeSchema,
  scopeLabel: string().min(2).max(12),
  selection: sensitiveManualSelectionSchema,
  token: sensitiveManualTokenFieldSchema,
  materials: array(sensitiveManualMaterialSchema).min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  byMaterial: array(sensitiveManualByMaterialSchema).min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  hitCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  affectedMaterialCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  crossMaterialHitCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  subsumed: array(sensitiveManualSubsumedSchema).max(2e4),
  planDigest: shas$3,
  stats: sensitiveManualPlanStatsSchema
};
const SENSITIVE_MANUAL_PLAN_KEYS = Object.keys(planShape);
const sensitiveManualPlanSchema = strictObject(planShape).superRefine((plan, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (plan.scopeLabel !== SENSITIVE_MANUAL_SCOPE_LABELS[plan.scope])
    invalid("A plan is labelled with the scope it was asked for");
  const documents = /* @__PURE__ */ new Map();
  for (const material2 of plan.materials) {
    const points = unicodeCodePoints(material2.text);
    if (documents.has(material2.documentId)) invalid("Two materials share one document id");
    documents.set(material2.documentId, material2);
    let cursor = 0;
    material2.paragraphs.forEach((paragraph, index) => {
      if (paragraph.index !== index) invalid("Paragraphs are numbered by their place in the material");
      if (paragraph.textStart !== cursor) invalid("A paragraph does not begin where the one before it ended");
      cursor = paragraph.textStart + paragraph.length + 1;
    });
    if (cursor - 1 !== points.length)
      invalid("The paragraphs are not the text split on its newlines");
    if (material2.pages !== null) {
      let pageCursor = 0;
      material2.pages.forEach((page2, index) => {
        if (page2.page !== index + 1) invalid("Pages are numbered by their place in the material");
        if (page2.start !== pageCursor || page2.end <= page2.start || page2.end > points.length)
          invalid("A page map that does not partition the text reports a hit on no page, or on two");
        pageCursor = page2.end;
      });
      if (pageCursor !== points.length) invalid("The page map does not reach the end of the text");
    }
    material2.hits.forEach((hit, index) => {
      if (hit.documentId !== material2.documentId) invalid("A hit is filed under a material it is not in");
      if (!(hit.start < hit.end) || hit.end > points.length)
        invalid("A hit that is empty or past the end of its material describes nothing");
      if (points.slice(hit.start, hit.end).join("") !== hit.text)
        invalid("A hit is not the material's words at the coordinates it reports");
      const segments = manualHitSegments(material2.paragraphs, hit.start, hit.end);
      if (JSON.stringify(segments) !== JSON.stringify(hit.segments))
        invalid("A hit's segments are not the pieces of it that lie inside a paragraph");
      if (hit.segments.length > 0) {
        if (hit.segments[0].paragraphIndex !== hit.firstParagraph || hit.segments.at(-1).paragraphIndex !== hit.lastParagraph)
          invalid("A hit says it begins and ends in paragraphs its segments do not name");
        if (hit.segments[0].start !== hit.start || hit.segments.at(-1).end !== hit.end)
          invalid("A hit's segments do not rejoin to the hit");
      }
      if (JSON.stringify(hit.pages) !== JSON.stringify(manualPagesOf(material2.pages, hit.start, hit.end)))
        invalid("A hit reports a page the material's own map does not put it on");
      if (index > 0 && material2.hits[index - 1].end > hit.start)
        invalid("Two hits of one rule overlap, so the draft would depend on the splice order");
    });
  }
  const selection = plan.selection;
  const chosen = documents.get(selection.documentId);
  if (chosen === void 0) invalid("The selection is in a material this plan does not carry");
  else {
    if (unicodeCodePoints(chosen.text).slice(selection.start, selection.end).join("") !== selection.text)
      invalid("The selection is not the material's words at the coordinates it reports");
    if (selection.end - selection.start !== selection.length)
      invalid("A selection's length is not the distance between its ends");
    const segments = manualHitSegments(chosen.paragraphs, selection.start, selection.end);
    if (segments.length !== selection.paragraphCount)
      invalid("A selection's paragraph count is not how many paragraphs its segments touch");
    if (segments.length === 0) invalid("A selection that touches no paragraph has nowhere to be shown");
    if (selection.start === selection.end) invalid("A selection of no characters selects nothing");
    if (JSON.stringify(selection.pages) !== JSON.stringify(manualPagesOf(chosen.pages, selection.start, selection.end)))
      invalid("A selection reports a page the material's own map does not put it on");
  }
  const listed = plan.materials.flatMap((material2) => material2.hits);
  const counted = plan.byMaterial.reduce((total, entry) => total + entry.hitCount, 0);
  if (plan.hitCount !== listed.length || plan.hitCount !== counted)
    invalid("The hit count is not the length of the enumeration it summarises");
  if (plan.crossMaterialHitCount !== listed.length) invalid("The cross-material count is not the enumeration either");
  if (plan.affectedMaterialCount !== plan.materials.length)
    invalid("A material with a hit is exactly one that appears in the materials list");
  if (plan.materials.some((material2) => material2.hits.length === 0))
    invalid("A plan that lists a material it did not reach reports a reach it does not have");
  if (plan.materials.length === 0) invalid("A plan that reached nothing is not a plan");
  for (const entry of plan.byMaterial) {
    const material2 = documents.get(entry.documentId);
    if (material2 === void 0) invalid("A per-material count names a material the plan does not carry");
    else {
      if (material2.hits.length !== entry.hitCount)
        invalid("A per-material count is not that material's hits");
      const characters2 = material2.hits.reduce((total, hit) => total + (hit.end - hit.start), 0);
      if (characters2 !== entry.redactedCharacterCount)
        invalid("A per-material character count is not the characters its hits cover");
    }
  }
  if (new Set(plan.byMaterial.map((entry) => entry.documentId)).size !== plan.byMaterial.length)
    invalid("A material is counted once");
  const rowIds = plan.subsumed.map((entry) => entry.rowId);
  if (new Set(rowIds).size !== rowIds.length) invalid("A row is reported once, however many hits swallowed it");
  for (const entry of plan.subsumed) {
    const material2 = documents.get(entry.documentId);
    const inside = material2 !== void 0 && material2.hits.some((hit) => hit.start <= entry.start && entry.end <= hit.end);
    if (!inside) invalid("A subsumed row is not wholly inside a hit of its own material");
  }
  if (plan.stats.subsumedRowCount !== plan.subsumed.length)
    invalid("The subsumed count is not the list of rows it summarises");
  const stats = plan.stats;
  if (stats.affectedMaterialCount !== plan.affectedMaterialCount) invalid("Two counts of the same thing disagree");
  if (stats.crossMaterial !== plan.affectedMaterialCount > 1)
    invalid("A plan crosses materials exactly when it reached more than one");
  if (stats.hitCount !== plan.hitCount || stats.crossMaterialHitCount !== plan.crossMaterialHitCount)
    invalid("The statistics are not the sums of what they summarise");
  if (stats.paragraphCount !== plan.materials.reduce((total, material2) => total + material2.paragraphs.length, 0))
    invalid("The paragraph count is not the paragraphs that were listed");
  if (stats.selectionLength !== selection.length) invalid("The two lengths of one selection disagree");
  const characters = listed.reduce((total, hit) => total + (hit.end - hit.start), 0);
  if (stats.redactedCharacterCount !== characters)
    invalid("The character count is not the characters the hits cover");
  if (stats.caseMaterialCount < plan.materials.length)
    invalid("A plan cannot reach more materials than the case has");
});
const recordShape = {
  seq: number().int().min(1).max(SENSITIVE_MANUAL_MAX_RULES),
  ruleId: ruleIdSchema,
  kind: sensitiveManualRecordKindSchema,
  documentId: documentIdSchema$1.nullable(),
  start: offsetSchema$2.nullable(),
  end: offsetSchema$2.nullable(),
  categoryId: categorySchema.nullable(),
  scope: sensitiveManualScopeSchema.nullable(),
  token: tokenSchema.nullable(),
  actor: actorSchema,
  at: atSchema,
  valueDigest: shas$3,
  hitCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE).nullable(),
  hitDigest: shas$3.nullable(),
  revokes: number().int().min(1).max(SENSITIVE_MANUAL_MAX_RULES).nullable(),
  previousDigest: shas$3.nullable(),
  digest: shas$3
};
const SENSITIVE_MANUAL_RECORD_KEYS = Object.keys(recordShape);
const sensitiveManualRecordSchema = strictObject(recordShape).superRefine((record2, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const payload = [
    record2.documentId,
    record2.start,
    record2.end,
    record2.categoryId,
    record2.scope,
    record2.token,
    record2.hitCount,
    record2.hitDigest
  ];
  if (record2.kind === SENSITIVE_MANUAL_ADD_KIND) {
    if (payload.some((value) => value === null)) invalid("An added rule with no selection is a rule with no content");
    if (record2.revokes !== null) invalid("An added rule that withdraws something is two records in one");
    if (record2.ruleId !== `rule-${String(record2.seq).padStart(6, "0")}`)
      invalid("A rule's name is a function of the place in the trail that created it");
  } else {
    if (payload.some((value) => value !== null)) invalid("A withdrawal carries no selection of its own");
    if (record2.revokes === null || record2.revokes >= record2.seq)
      invalid("A withdrawal reaches back no further than the record before it");
    if (record2.ruleId !== `rule-${String(record2.revokes).padStart(6, "0")}`)
      invalid("The two spellings of the rule a withdrawal names have to agree");
  }
});
const journalShape = {
  manualVersion: literal(SENSITIVE_MANUAL_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  saltFingerprint: shas$3,
  records: array(sensitiveManualRecordSchema).max(SENSITIVE_MANUAL_MAX_RULES)
};
const SENSITIVE_MANUAL_JOURNAL_KEYS = Object.keys(journalShape);
strictObject(journalShape).superRefine((journal, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  let previous = null;
  journal.records.forEach((record2, index) => {
    if (record2.seq !== index + 1) invalid("A trail whose sequence numbers have a gap is not a history");
    if (record2.previousDigest !== previous) invalid("A record does not link to the record before it");
    previous = record2.digest;
  });
});
const pieceShape = {
  kind: _enum(["plain", "token"]),
  ruleId: ruleIdSchema.nullable(),
  text: unicodeScalarTextSchema(0, SENSITIVE_MANUAL_MAX_TEXT)
};
const SENSITIVE_MANUAL_PIECE_KEYS = Object.keys(pieceShape);
const sensitiveManualPieceSchema = strictObject(pieceShape).superRefine((piece, ctx) => {
  if (piece.kind === "token" !== (piece.ruleId !== null))
    ctx.addIssue({ code: "custom", message: "A token piece names the rule that produced it, and a plain one names none" });
  if (piece.kind === "token" && unicodeCodePointLength(piece.text) === 0)
    ctx.addIssue({ code: "custom", message: "A token replaces words with something" });
});
const draftDocumentShape = {
  documentId: documentIdSchema$1,
  text: unicodeScalarTextSchema(0, SENSITIVE_MANUAL_MAX_TEXT),
  length: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT),
  pieces: array(sensitiveManualPieceSchema).min(1).max(2 * SENSITIVE_MANUAL_MAX_HITS_PER_RULE + 1),
  replacedHitCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  redactedCharacterCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT),
  plainCharacterCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT),
  tokenCharacterCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT)
};
const SENSITIVE_MANUAL_DRAFT_DOCUMENT_KEYS = Object.keys(draftDocumentShape);
const sensitiveManualDraftDocumentSchema = strictObject(draftDocumentShape);
const draftRuleShape = {
  ruleId: ruleIdSchema,
  seq: number().int().min(1).max(SENSITIVE_MANUAL_MAX_RULES),
  inForce: boolean(),
  documentId: documentIdSchema$1,
  start: offsetSchema$2,
  end: offsetSchema$2,
  categoryId: categorySchema,
  scope: sensitiveManualScopeSchema,
  token: tokenSchema,
  hitCount: number().int().min(1).max(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  valueDigest: shas$3,
  revokedBy: number().int().min(1).max(SENSITIVE_MANUAL_MAX_RULES).nullable()
};
const SENSITIVE_MANUAL_DRAFT_RULE_KEYS = Object.keys(draftRuleShape);
const sensitiveManualDraftRuleSchema = strictObject(draftRuleShape).superRefine((rule2, ctx) => {
  if (rule2.inForce !== (rule2.revokedBy === null))
    ctx.addIssue({ code: "custom", message: "A rule is in force exactly when nothing withdrew it" });
  if (!(rule2.start < rule2.end)) ctx.addIssue({ code: "custom", message: "A rule selects no characters" });
});
const draftHitShape = {
  ruleId: ruleIdSchema,
  documentId: documentIdSchema$1,
  start: offsetSchema$2,
  end: offsetSchema$2,
  text: textSchema
};
const SENSITIVE_MANUAL_DRAFT_HIT_KEYS = Object.keys(draftHitShape);
const sensitiveManualDraftHitSchema = strictObject(draftHitShape);
const draftStatsShape = {
  ruleCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES),
  inForceCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES),
  revokedCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES),
  hitCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  replacedHitCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  replacedRuleCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES),
  tokenCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  redactedCharacterCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT * SENSITIVE_MANUAL_MAX_DOCUMENTS),
  plainCharacterCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT * SENSITIVE_MANUAL_MAX_DOCUMENTS),
  draftLength: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT * SENSITIVE_MANUAL_MAX_DOCUMENTS),
  sourceLength: number().int().min(0).max(SENSITIVE_MANUAL_MAX_TEXT * SENSITIVE_MANUAL_MAX_DOCUMENTS),
  unplacedRowCount: number().int().min(0).max(2e4),
  affectedMaterialCount: number().int().min(0).max(SENSITIVE_MANUAL_MAX_DOCUMENTS)
};
const SENSITIVE_MANUAL_DRAFT_STATS_KEYS = Object.keys(draftStatsShape);
const sensitiveManualDraftStatsSchema = strictObject(draftStatsShape);
const draftShape = {
  manualVersion: literal(SENSITIVE_MANUAL_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  documents: array(sensitiveManualDraftDocumentSchema).min(1).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  rules: array(sensitiveManualDraftRuleSchema).max(SENSITIVE_MANUAL_MAX_RULES),
  hits: array(sensitiveManualDraftHitSchema).max(SENSITIVE_MANUAL_MAX_RULES * SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  byMaterial: array(sensitiveManualByMaterialSchema).max(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  stats: sensitiveManualDraftStatsSchema
};
const SENSITIVE_MANUAL_DRAFT_KEYS = Object.keys(draftShape);
const sensitiveManualDraftSchema = strictObject(draftShape).superRefine((draft, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const rules = /* @__PURE__ */ new Map();
  draft.rules.forEach((rule2) => {
    if (rules.has(rule2.ruleId)) invalid("Two rules share one id");
    rules.set(rule2.ruleId, rule2);
  });
  const inForce = new Set([...rules.values()].filter((rule2) => rule2.inForce).map((rule2) => rule2.ruleId));
  const documents = /* @__PURE__ */ new Map();
  for (const document of draft.documents) {
    if (documents.has(document.documentId)) invalid("Two documents share one id");
    documents.set(document.documentId, document);
    if (document.pieces.map((piece) => piece.text).join("") !== document.text)
      invalid("A draft is not its pieces read in order");
    if (unicodeCodePointLength(document.text) !== document.length) invalid("A draft's length is not the length of its text");
    const mine = draft.hits.filter((hit) => hit.documentId === document.documentId).slice().sort((left, right) => left.start - right.start);
    const pieces = document.pieces.filter((piece) => piece.kind === "token");
    if (JSON.stringify(pieces.map((piece) => piece.ruleId)) !== JSON.stringify(mine.map((hit) => hit.ruleId)))
      invalid("The tokens in a draft are not the hits of that material, in order");
    pieces.forEach((piece, index) => {
      const rule2 = piece.ruleId === null ? void 0 : rules.get(piece.ruleId);
      if (rule2 === void 0) invalid("A token piece names a rule the draft does not carry");
      else if (piece.text !== rule2.token) invalid("A token piece is not the token of the rule that produced it");
      if (index < mine.length && piece.text !== rules.get(mine[index].ruleId)?.token)
        invalid("A hit was replaced by a token belonging to another rule");
    });
    if (document.replacedHitCount !== mine.length)
      invalid("A draft's replaced-hit count is not the hits of that material");
    const characters2 = mine.reduce((total, hit) => total + (hit.end - hit.start), 0);
    if (document.redactedCharacterCount !== characters2)
      invalid("A draft's character count is not the characters its hits cover");
    const plain = document.pieces.filter((piece) => piece.kind === "plain").reduce((total, piece) => total + unicodeCodePointLength(piece.text), 0);
    if (document.plainCharacterCount !== plain) invalid("The plain pieces are not the characters they say they are");
    const tokens = pieces.reduce((total, piece) => total + unicodeCodePointLength(piece.text), 0);
    if (document.tokenCharacterCount !== tokens) invalid("The token pieces are not the characters they say they are");
    if (document.length !== document.plainCharacterCount + document.tokenCharacterCount)
      invalid("A draft is its plain characters and its tokens and nothing else");
    for (const hit of mine) {
      if (!inForce.has(hit.ruleId)) invalid("A draft redacts with a rule that is not in force");
      if (!(hit.start < hit.end)) invalid("A draft reports a hit that covers no characters");
    }
  }
  for (const hit of draft.hits) {
    if (!documents.has(hit.documentId)) invalid("A hit is filed under a document the draft does not carry");
    if (!inForce.has(hit.ruleId)) invalid("A draft carries a hit of a rule that is not in force");
  }
  const counted = /* @__PURE__ */ new Map();
  for (const entry of draft.byMaterial) {
    if (counted.has(entry.documentId)) invalid("A draft counts a material twice");
    counted.set(entry.documentId, entry);
    const document = documents.get(entry.documentId);
    if (document === void 0) invalid("A draft counts a material it does not carry");
    else {
      const mine = draft.hits.filter((hit) => hit.documentId === entry.documentId);
      if (entry.hitCount !== mine.length) invalid("A draft's per-material count is not that material's hits");
      const characters2 = mine.reduce((total, hit) => total + (hit.end - hit.start), 0);
      if (entry.redactedCharacterCount !== characters2)
        invalid("A draft's per-material character count is not what its hits cover");
    }
  }
  for (const document of draft.documents)
    if (!counted.has(document.documentId))
      invalid("A draft that leaves a material out of its own account is a smaller case than it is");
  const stats = draft.stats;
  if (stats.ruleCount !== draft.rules.length) invalid("The rule count is not the rules that were listed");
  if (stats.inForceCount !== inForce.size) invalid("The in-force count is not the rules still standing");
  if (stats.revokedCount !== stats.ruleCount - stats.inForceCount)
    invalid("The withdrawn rules are the ones that are not in force, and there are no others");
  if (stats.replacedRuleCount !== stats.inForceCount) invalid("Only a rule in force replaces anything");
  if (stats.hitCount !== draft.hits.length) invalid("The hit count is not the hits that were listed");
  if (stats.replacedHitCount !== draft.hits.length) invalid("Every hit of a rule in force is replaced");
  if (stats.tokenCount !== draft.hits.length) invalid("One token per hit, and one hit per token");
  const characters = draft.hits.reduce((total, hit) => total + (hit.end - hit.start), 0);
  if (stats.redactedCharacterCount !== characters) invalid("The character count is not what the hits cover");
  if (stats.draftLength !== draft.documents.reduce((total, document) => total + document.length, 0))
    invalid("The draft length is not the lengths of the documents");
  if (stats.plainCharacterCount !== draft.documents.reduce((total, document) => total + document.plainCharacterCount, 0))
    invalid("The plain characters are not the documents' own");
  if (stats.affectedMaterialCount !== draft.documents.length)
    invalid("Every material of the case is in the draft, whether or not a rule reached it");
  if (stats.ruleCount !== rules.size) invalid("The count of rules is not the number of rules");
});
function manualHitSegments(paragraphs, start, end) {
  const segments = [];
  for (const paragraph of paragraphs) {
    const low = Math.max(start, paragraph.textStart);
    const high = Math.min(end, paragraph.textStart + paragraph.length);
    if (low < high) segments.push({ paragraphIndex: paragraph.index, start: low, end: high });
  }
  return segments;
}
function manualPagesOf(pages, start, end) {
  if (pages === null) return [];
  return pages.filter((page2) => page2.start < end && start < page2.end).map((page2) => page2.page);
}
strictObject({
  schemaVersion: literal(1),
  manualVersion: literal(SENSITIVE_MANUAL_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  scopes: array(sensitiveManualScopeSchema).min(1),
  scopeLabels: array(string().min(2)).length(SENSITIVE_MANUAL_SCOPES.length),
  thisScope: literal(SENSITIVE_MANUAL_THIS_SCOPE),
  afterScope: literal(SENSITIVE_MANUAL_AFTER_SCOPE),
  allScope: literal(SENSITIVE_MANUAL_ALL_SCOPE),
  recordKinds: array(sensitiveManualRecordKindSchema).min(1),
  addKind: literal(SENSITIVE_MANUAL_ADD_KIND),
  revokeKind: literal(SENSITIVE_MANUAL_REVOKE_KIND),
  requestKeys: array(string().min(1)).min(1),
  planKeys: array(string().min(1)).min(1),
  selectionKeys: array(string().min(1)).min(1),
  tokenKeys: array(string().min(1)).min(1),
  materialKeys: array(string().min(1)).min(1),
  paragraphKeys: array(string().min(1)).min(1),
  pageKeys: array(string().min(1)).min(1),
  segmentKeys: array(string().min(1)).min(1),
  hitKeys: array(string().min(1)).min(1),
  subsumedKeys: array(string().min(1)).min(1),
  byMaterialKeys: array(string().min(1)).min(1),
  planStatsKeys: array(string().min(1)).min(1),
  recordKeys: array(string().min(1)).min(1),
  journalKeys: array(string().min(1)).min(1),
  draftKeys: array(string().min(1)).min(1),
  pieceKeys: array(string().min(1)).min(1),
  draftDocumentKeys: array(string().min(1)).min(1),
  draftRuleKeys: array(string().min(1)).min(1),
  draftHitKeys: array(string().min(1)).min(1),
  draftStatsKeys: array(string().min(1)).min(1),
  maxRules: literal(SENSITIVE_MANUAL_MAX_RULES),
  maxHitsPerRule: literal(SENSITIVE_MANUAL_MAX_HITS_PER_RULE),
  maxSelectionLength: literal(SENSITIVE_MANUAL_MAX_SELECTION_LENGTH),
  maxDocuments: literal(SENSITIVE_MANUAL_MAX_DOCUMENTS),
  maxActor: literal(SENSITIVE_MANUAL_MAX_ACTOR),
  maxSalt: literal(SENSITIVE_MANUAL_MAX_SALT),
  tokenPattern: literal(SENSITIVE_MANUAL_TOKEN_PATTERN),
  atPattern: literal(SENSITIVE_MANUAL_AT_PATTERN),
  ruleIdPattern: literal(SENSITIVE_MANUAL_RULE_ID_PATTERN),
  guardCodes: array(sensitiveManualCodeSchema).min(1),
  codes: array(sensitiveManualCodeSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.join() === right.join();
  if (!same(contract.scopes, SENSITIVE_MANUAL_SCOPES)) invalid("The pin omits a scope");
  if (!same(contract.scopeLabels, SENSITIVE_MANUAL_SCOPES.map((scope) => SENSITIVE_MANUAL_SCOPE_LABELS[scope])))
    invalid("The pin's labels are not the labels of the scopes it lists");
  if (!same(contract.recordKinds, SENSITIVE_MANUAL_RECORD_KINDS)) invalid("The pin omits a kind of record");
  if (!same(contract.codes, sensitiveManualCodeSchema.options)) invalid("The pin omits a refusal code");
  if (!same(contract.guardCodes, SENSITIVE_MANUAL_GUARD_CODES))
    invalid("The pin disagrees about which refusals are guards");
  if (!contract.guardCodes.every((code) => sensitiveManualCodeSchema.options.includes(code)))
    invalid("A guard that is not a code is not a guard");
  if (contract.guardCodes.length >= contract.codes.length)
    invalid('If every refusal were a guard, "no well-formed case raises one" would say nothing');
  const tuples = [
    [contract.requestKeys, SENSITIVE_MANUAL_REQUEST_KEYS],
    [contract.planKeys, SENSITIVE_MANUAL_PLAN_KEYS],
    [contract.selectionKeys, SENSITIVE_MANUAL_SELECTION_KEYS],
    [contract.tokenKeys, SENSITIVE_MANUAL_TOKEN_KEYS],
    [contract.materialKeys, SENSITIVE_MANUAL_MATERIAL_KEYS],
    [contract.paragraphKeys, SENSITIVE_MANUAL_PARAGRAPH_KEYS],
    [contract.pageKeys, SENSITIVE_MANUAL_PAGE_KEYS],
    [contract.segmentKeys, SENSITIVE_MANUAL_SEGMENT_KEYS],
    [contract.hitKeys, SENSITIVE_MANUAL_HIT_KEYS],
    [contract.subsumedKeys, SENSITIVE_MANUAL_SUBSUMED_KEYS],
    [contract.byMaterialKeys, SENSITIVE_MANUAL_BY_MATERIAL_KEYS],
    [contract.planStatsKeys, SENSITIVE_MANUAL_PLAN_STATS_KEYS],
    [contract.recordKeys, SENSITIVE_MANUAL_RECORD_KEYS],
    [contract.journalKeys, SENSITIVE_MANUAL_JOURNAL_KEYS],
    [contract.draftKeys, SENSITIVE_MANUAL_DRAFT_KEYS],
    [contract.pieceKeys, SENSITIVE_MANUAL_PIECE_KEYS],
    [contract.draftDocumentKeys, SENSITIVE_MANUAL_DRAFT_DOCUMENT_KEYS],
    [contract.draftRuleKeys, SENSITIVE_MANUAL_DRAFT_RULE_KEYS],
    [contract.draftHitKeys, SENSITIVE_MANUAL_DRAFT_HIT_KEYS],
    [contract.draftStatsKeys, SENSITIVE_MANUAL_DRAFT_STATS_KEYS]
  ];
  if (!tuples.every(([pinned, declared]) => same(pinned, declared)))
    invalid("A key tuple in the pin is not the shape it describes");
});
({
  scopes: [...SENSITIVE_MANUAL_SCOPES],
  scopeLabels: SENSITIVE_MANUAL_SCOPES.map((scope) => SENSITIVE_MANUAL_SCOPE_LABELS[scope]),
  recordKinds: [...SENSITIVE_MANUAL_RECORD_KINDS],
  requestKeys: [...SENSITIVE_MANUAL_REQUEST_KEYS],
  planKeys: [...SENSITIVE_MANUAL_PLAN_KEYS],
  selectionKeys: [...SENSITIVE_MANUAL_SELECTION_KEYS],
  tokenKeys: [...SENSITIVE_MANUAL_TOKEN_KEYS],
  materialKeys: [...SENSITIVE_MANUAL_MATERIAL_KEYS],
  paragraphKeys: [...SENSITIVE_MANUAL_PARAGRAPH_KEYS],
  pageKeys: [...SENSITIVE_MANUAL_PAGE_KEYS],
  segmentKeys: [...SENSITIVE_MANUAL_SEGMENT_KEYS],
  hitKeys: [...SENSITIVE_MANUAL_HIT_KEYS],
  subsumedKeys: [...SENSITIVE_MANUAL_SUBSUMED_KEYS],
  byMaterialKeys: [...SENSITIVE_MANUAL_BY_MATERIAL_KEYS],
  planStatsKeys: [...SENSITIVE_MANUAL_PLAN_STATS_KEYS],
  recordKeys: [...SENSITIVE_MANUAL_RECORD_KEYS],
  journalKeys: [...SENSITIVE_MANUAL_JOURNAL_KEYS],
  draftKeys: [...SENSITIVE_MANUAL_DRAFT_KEYS],
  pieceKeys: [...SENSITIVE_MANUAL_PIECE_KEYS],
  draftDocumentKeys: [...SENSITIVE_MANUAL_DRAFT_DOCUMENT_KEYS],
  draftRuleKeys: [...SENSITIVE_MANUAL_DRAFT_RULE_KEYS],
  draftHitKeys: [...SENSITIVE_MANUAL_DRAFT_HIT_KEYS],
  draftStatsKeys: [...SENSITIVE_MANUAL_DRAFT_STATS_KEYS],
  guardCodes: [...SENSITIVE_MANUAL_GUARD_CODES]
});
const SENSITIVE_REGIONS_VERSION = "sensitive-regions-v1";
const SENSITIVE_REGION_FILL = [0, 0, 0, 255];
const SENSITIVE_REGION_MAX_PAGES = 20;
const SENSITIVE_REGION_MAX_SIDE = 2400;
const SENSITIVE_REGION_MAX_PIXELS = 1e6;
const SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE = 2e3;
const SENSITIVE_REGION_MAX_DOCUMENTS = 64;
const SENSITIVE_REGION_MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const SENSITIVE_REGION_MAX_TEXT = 1e6;
const SENSITIVE_REGION_MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const SENSITIVE_REGION_BLOCK_ID_PATTERN = "p\\d{4}-b\\d{4}\\Z";
const sensitiveRegionMessages = Object.freeze({
  SENSITIVE_REGION_INPUT_INVALID: "图片区域输入无效（材料、页面、区块或图片不符合契约），未给出坐标。",
  SENSITIVE_REGION_DOCUMENT_UNKNOWN: "输入指向本案不存在的材料，拒绝按残缺的材料作答。",
  SENSITIVE_REGION_TEXT_MISMATCH: "识别文本与区块不一致，坐标会落在错误的位置，拒绝作答。",
  SENSITIVE_REGION_SPAN_SPLIT: "发现跨过了两个识别区块，一个矩形无法同时盖住两处，拒绝作答。",
  SENSITIVE_REGION_KEEP_MASK_CONFLICT: "同一识别区块既有明确保留的文字又有需要遮挡的内容；缺少词级坐标，拒绝遮住保留像素。",
  SENSITIVE_REGION_REGION_STALE: "遮框计划与当前图片或回执不符，拒绝按旧计划涂改这张图片。",
  SENSITIVE_REGION_AGENT_UNPUBLISHABLE: "本案仍有未定论的发现，发布稿会保留原文，因此不产出任何输出图片。",
  SENSITIVE_REGION_IMAGE_UNCHANGED: "遮框存在但没有任何像素被改变：文字已改而图片未改，属于本层必须拒绝的最严重情形。",
  SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED: "遮框之外的像素被改动，拒绝对未展示的区域动手。"
});
const SENSITIVE_REGION_GUARD_CODES = [
  "SENSITIVE_REGION_IMAGE_UNCHANGED",
  "SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED"
];
const sensitiveRegionCodeSchema = _enum(
  Object.keys(sensitiveRegionMessages)
);
const sha$3 = string().regex(/^[a-f0-9]{64}$/);
const coordinate$1 = number().int().min(0).max(SENSITIVE_REGION_MAX_SIDE);
const bboxSchema = tuple([coordinate$1, coordinate$1, coordinate$1, coordinate$1]);
const blockIdSchema = string().regex(/^p\d{4}-b\d{4}$/);
const sensitiveRegionRowIdSchema = string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const sensitiveRegionMentionIdSchema = string().min(3).max(80).regex(/^[A-Za-z0-9_-]+:\d+$/);
const sensitiveRegionDocumentIdSchema = string().min(1).max(64).regex(/^[A-Za-z0-9_.-]{1,64}$/);
const sensitiveRegionTokenSchema = string().min(3).max(40).regex(/^【[^【】\n]{1,20}\d{1,6}】$/);
const sensitiveRegionFillSchema = array(number().int().min(0).max(255)).length(4);
const offsetSchema$1 = number().int().min(0).max(SENSITIVE_REGION_MAX_TEXT);
const byteLengthSchema = number().int().min(1).max(SENSITIVE_REGION_MAX_OUTPUT_BYTES);
const imageBase64Schema = string().min(4).max(Math.ceil(SENSITIVE_REGION_MAX_OUTPUT_BYTES / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/).startsWith("iVBORw0KGgo");
const sensitiveRegionBlockSchema = strictObject({
  blockId: blockIdSchema,
  bbox: bboxSchema,
  text: string().min(1).max(SENSITIVE_REGION_MAX_TEXT),
  textStart: offsetSchema$1,
  rowIds: array(sensitiveRegionRowIdSchema).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE)
}).superRefine((block2, ctx) => {
  if (degenerate(block2.bbox))
    ctx.addIssue({ code: "custom", message: "A degenerate block describes no pixels" });
});
const sensitiveRegionBoxSchema = strictObject({
  blockId: blockIdSchema,
  page: number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  bbox: bboxSchema,
  fill: sensitiveRegionFillSchema,
  rowIds: array(sensitiveRegionRowIdSchema).min(1).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE)
}).superRefine((box2, ctx) => {
  if (degenerate(box2.bbox))
    ctx.addIssue({ code: "custom", message: "A degenerate box describes no pixels" });
});
const sensitiveRegionOccurrenceSchema = strictObject({
  rowId: sensitiveRegionRowIdSchema,
  mentionId: sensitiveRegionMentionIdSchema,
  categoryId: sensitiveCategoryIdSchema,
  risk: _enum(SENSITIVE_REVIEW_RISKS),
  text: string().min(1).max(SENSITIVE_REGION_MAX_TEXT),
  token: sensitiveRegionTokenSchema.nullable(),
  page: number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  blockId: blockIdSchema,
  ocrStart: offsetSchema$1,
  ocrEnd: offsetSchema$1,
  bbox: bboxSchema,
  placed: boolean()
});
const sensitiveRegionOutputSchema = strictObject({
  outputSha256: sha$3,
  bytes: byteLengthSchema,
  image: imageBase64Schema,
  boxCount: number().int().min(0).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  boxPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS),
  changedPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS),
  filledPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS),
  outsideChangedPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS),
  inputPixelSha256: sha$3,
  outputPixelSha256: sha$3,
  reencoded: boolean()
});
const sensitiveRegionPageSchema = strictObject({
  page: number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  width: number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  height: number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  // 2 and 6 in PNG's own numbering: truecolour, with or without alpha.  A
  // palette or greyscale page is refused by the reader rather than converted, so
  // a four-byte fill is the widest thing this layer ever writes and a three-byte
  // one is the narrowest.
  channels: union([literal(3), literal(4)]),
  imageSha256: sha$3,
  blocks: array(sensitiveRegionBlockSchema).min(1).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  boxes: array(sensitiveRegionBoxSchema).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  occurrences: array(sensitiveRegionOccurrenceSchema).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  output: sensitiveRegionOutputSchema.nullable(),
  refusalCode: sensitiveRegionCodeSchema.nullable()
});
const sensitiveRegionMaterialSchema = strictObject({
  documentId: sensitiveRegionDocumentIdSchema,
  text: string().min(1).max(SENSITIVE_REGION_MAX_TEXT),
  pages: array(sensitiveRegionPageSchema).min(1).max(SENSITIVE_REGION_MAX_PAGES)
});
const sensitiveRegionStatsSchema = strictObject({
  materialCount: number().int().min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS),
  pageCount: number().int().min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  blockCount: number().int().min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES * SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  occurrenceCount: number().int().min(0).max(2e4),
  placedOccurrenceCount: number().int().min(0).max(2e4),
  blockingCount: number().int().min(0).max(2e4),
  boxCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES * SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  coveredOccurrenceCount: number().int().min(0).max(2e4),
  plannedBoxPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PIXELS),
  outputPageCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  paintedPageCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  unchangedPageCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  refusedPageCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  boxPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PIXELS),
  changedPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PIXELS),
  filledPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PIXELS),
  outsideChangedPixelCount: number().int().min(0).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PIXELS)
});
const regionPlanPageSchema = sensitiveRegionPageSchema.omit({ output: true, refusalCode: true });
const regionPlanMaterialSchema = strictObject({
  documentId: sensitiveRegionDocumentIdSchema,
  text: string().min(1).max(SENSITIVE_REGION_MAX_TEXT),
  pages: array(regionPlanPageSchema).min(1).max(SENSITIVE_REGION_MAX_PAGES)
});
const regionPlanStatsSchema = sensitiveRegionStatsSchema.pick({
  materialCount: true,
  pageCount: true,
  blockCount: true,
  occurrenceCount: true,
  placedOccurrenceCount: true,
  blockingCount: true,
  boxCount: true,
  coveredOccurrenceCount: true,
  plannedBoxPixelCount: true
});
const sensitiveRegionPlanSchema = strictObject({
  regionVersion: literal(SENSITIVE_REGIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  fill: sensitiveRegionFillSchema,
  publishable: boolean(),
  refusalCode: sensitiveRegionCodeSchema.nullable(),
  blockingRowIds: array(sensitiveRegionRowIdSchema).max(2e4),
  materials: array(regionPlanMaterialSchema).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS),
  regionDigest: sha$3,
  stats: regionPlanStatsSchema
}).superRefine((plan, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (plan.publishable !== (plan.blockingRowIds.length === 0) || plan.publishable !== (plan.refusalCode === null)) invalid("The blocking rows decide publishability");
  const pages = plan.materials.flatMap((material2) => material2.pages);
  const blocks = pages.flatMap((page2) => page2.blocks);
  const boxes = pages.flatMap((page2) => page2.boxes);
  const occurrences = pages.flatMap((page2) => page2.occurrences);
  if (plan.stats.materialCount !== plan.materials.length || plan.stats.pageCount !== pages.length || plan.stats.blockCount !== blocks.length || plan.stats.boxCount !== boxes.length || plan.stats.occurrenceCount !== occurrences.length || plan.stats.placedOccurrenceCount !== occurrences.filter((row) => row.placed).length || plan.stats.blockingCount !== plan.blockingRowIds.length || plan.stats.coveredOccurrenceCount !== boxes.reduce((sum, box2) => sum + box2.rowIds.length, 0) || plan.stats.plannedBoxPixelCount !== boxes.reduce((sum, box2) => sum + (box2.bbox[2] - box2.bbox[0]) * (box2.bbox[3] - box2.bbox[1]), 0))
    invalid("The region counts must describe the boxes and occurrences returned");
  for (const page2 of pages) {
    const byId = new Map(page2.blocks.map((block2) => [block2.blockId, block2]));
    for (const box2 of page2.boxes) {
      const block2 = byId.get(box2.blockId);
      if (!block2 || box2.page !== page2.page || box2.bbox.join() !== block2.bbox.join() || box2.fill.join() !== plan.fill.join()) invalid("A box must cover its own recognised block");
    }
  }
});
function bboxArea(bbox2) {
  return (bbox2[2] - bbox2[0]) * (bbox2[3] - bbox2[1]);
}
function degenerate(bbox2) {
  return bbox2[0] >= bbox2[2] || bbox2[1] >= bbox2[3];
}
function overlaps(left, right) {
  return left[0] < right[2] && right[0] < left[2] && left[1] < right[3] && right[1] < left[3];
}
strictObject({
  regionVersion: literal(SENSITIVE_REGIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  fill: sensitiveRegionFillSchema,
  publishable: boolean(),
  refusalCode: sensitiveRegionCodeSchema.nullable(),
  blockingRowIds: array(sensitiveRegionRowIdSchema).max(2e4),
  materials: array(sensitiveRegionMaterialSchema).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS),
  regionDigest: sha$3,
  stats: sensitiveRegionStatsSchema
}).superRefine((preview, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (preview.publishable !== (preview.refusalCode === null))
    invalid("A document that can be published carries no refusal, and one that cannot carries it");
  if (preview.publishable !== (preview.blockingRowIds.length === 0))
    invalid("A document is publishable exactly when nothing is blocking it");
  if (!preview.publishable && preview.refusalCode !== "SENSITIVE_REGION_AGENT_UNPUBLISHABLE")
    invalid("The only reason a page is withheld here is an unresolved case");
  if (new Set(preview.blockingRowIds).size !== preview.blockingRowIds.length)
    invalid("A row is named once, however often it was listed");
  if (preview.fill.join() !== SENSITIVE_REGION_FILL.join())
    invalid("The whole document is covered in the declared fill, not in a per-page colour");
  if (preview.fill[3] !== 255)
    invalid("A translucent fill leaves the value legible under the box");
  const totals = {
    boxCount: 0,
    covered: 0,
    occurrences: 0,
    placed: 0,
    blocks: 0,
    plannedBoxPixelCount: 0,
    outputPageCount: 0,
    paintedPageCount: 0,
    unchangedPageCount: 0,
    refusedPageCount: 0,
    boxPixelCount: 0,
    changedPixelCount: 0,
    filledPixelCount: 0,
    outsideChangedPixelCount: 0,
    pageCount: 0
  };
  const documents = /* @__PURE__ */ new Set();
  for (const material2 of preview.materials) {
    if (documents.has(material2.documentId)) invalid("Two materials share one document id");
    documents.add(material2.documentId);
    let cursor = 0;
    for (const page2 of material2.pages)
      for (const block2 of page2.blocks) {
        if (block2.textStart !== cursor)
          invalid("A block does not begin where the block before it ended");
        if (material2.text.slice(block2.textStart, block2.textStart + block2.text.length) !== block2.text)
          invalid("A block is not the recognised text at the place it says it is");
        cursor += block2.text.length + 1;
      }
    if (cursor - 1 !== material2.text.length)
      invalid("The recognised text is not its blocks read in order");
    if ([...material2.text].length !== material2.text.length)
      invalid("A character outside the basic plane has no single index in both languages");
    material2.pages.forEach((page2, index) => {
      totals.pageCount += 1;
      if (page2.page !== index + 1) invalid("Pages are numbered by their place in the material");
      if (page2.width * page2.height > SENSITIVE_REGION_MAX_PIXELS)
        invalid("A page larger than the pixel ceiling is not one this layer will decode");
      const blockIds = /* @__PURE__ */ new Map();
      const blocksById = /* @__PURE__ */ new Map();
      for (const block2 of page2.blocks) {
        totals.blocks += 1;
        if (blockIds.has(block2.blockId)) invalid("Two blocks on one page share an id");
        if (!block2.blockId.startsWith(`p${String(page2.page).padStart(4, "0")}-`))
          invalid("A block is not named after the page it is on");
        if (degenerate(block2.bbox)) invalid("A degenerate block describes no pixels");
        if (block2.bbox[2] > page2.width || block2.bbox[3] > page2.height)
          invalid("A block outside its own page describes a different picture");
        blockIds.set(block2.blockId, block2.bbox);
        blocksById.set(block2.blockId, block2);
      }
      for (const first of page2.blocks)
        for (const second of page2.blocks)
          if (first !== second && overlaps(first.bbox, second.bbox))
            invalid("Overlapping blocks make the painted area depend on the order they were painted");
      const boxes = /* @__PURE__ */ new Map();
      for (const box2 of page2.boxes) {
        totals.boxCount += 1;
        totals.plannedBoxPixelCount += bboxArea(box2.bbox);
        if (box2.page !== page2.page) invalid("A box is filed on a page it is not on");
        if (boxes.has(box2.blockId)) invalid("One block needs one box, not two");
        const blockBbox = blockIds.get(box2.blockId);
        if (blockBbox === void 0) invalid("A box must be a recognised block");
        else if (blockBbox.join() !== box2.bbox.join())
          invalid("The box is not the rectangle of the block it names");
        if (degenerate(box2.bbox)) invalid("A degenerate box would make the fill a claim about nothing");
        if (box2.bbox[2] > page2.width || box2.bbox[3] > page2.height)
          invalid("A box outside its own page cannot be painted");
        if (box2.fill.join() !== preview.fill.join())
          invalid("Every box is painted in the document fill");
        if (new Set(box2.rowIds).size !== box2.rowIds.length)
          invalid("A box names an occurrence once");
        boxes.set(box2.blockId, box2);
      }
      for (const first of page2.boxes)
        for (const second of page2.boxes)
          if (first !== second && overlaps(first.bbox, second.bbox))
            invalid("Two boxes over the same pixels are not two redactions");
      const named = /* @__PURE__ */ new Map();
      for (const occurrence of page2.occurrences) {
        totals.occurrences += 1;
        if (occurrence.placed) totals.placed += 1;
        if (occurrence.page !== page2.page) invalid("An occurrence is filed on a page it is not on");
        if (occurrence.placed !== (occurrence.token !== null))
          invalid("An occurrence with no proposed replacement cannot have been placed");
        if (material2.text.slice(occurrence.ocrStart, occurrence.ocrEnd) !== occurrence.text)
          invalid("The coordinates do not point at the value they claim to describe");
        const block2 = blockIds.get(occurrence.blockId);
        const owner = blocksById.get(occurrence.blockId);
        if (block2 === void 0 || owner === void 0)
          invalid("An occurrence must sit in a recognised block");
        else if (block2.join() !== occurrence.bbox.join())
          invalid("The occurrence claims a rectangle its block does not have");
        else if (occurrence.ocrStart < owner.textStart || occurrence.ocrEnd > owner.textStart + owner.text.length)
          invalid("An occurrence sits outside the block it is filed under");
        const box2 = boxes.get(occurrence.blockId);
        if (box2 === void 0) invalid("Every occurrence is covered by the box over its block");
        else if (!box2.rowIds.includes(occurrence.rowId))
          invalid("The box over the block does not name the occurrence it covers");
        else if (named.has(occurrence.rowId)) invalid("An occurrence is covered twice");
        else named.set(occurrence.rowId, occurrence.blockId);
        const elsewhere = [...boxes.values()].find((other) => other.rowIds.includes(occurrence.rowId));
        if (elsewhere !== void 0 && elsewhere.blockId !== occurrence.blockId)
          invalid("An occurrence is named by a box over another block");
      }
      for (const box2 of page2.boxes) totals.covered += box2.rowIds.length;
      const output = page2.output;
      if (output === null) {
        totals.refusedPageCount += 1;
        if (page2.refusalCode !== "SENSITIVE_REGION_AGENT_UNPUBLISHABLE")
          invalid("A page with no output is withheld for one reason only");
      } else {
        totals.outputPageCount += 1;
        if (page2.refusalCode !== null) invalid("A page with an output carries no refusal");
        if (output.boxCount !== page2.boxes.length)
          invalid("The render counted a different number of boxes than the page holds");
        if (output.boxCount > 0 !== (output.inputPixelSha256 !== output.outputPixelSha256))
          invalid("The pixels moved exactly when there was a box to paint");
        if (output.boxCount > 0 !== output.reencoded)
          invalid("A page is re-encoded exactly when it was painted");
        if (output.boxCount > 0 !== (output.outputSha256 !== page2.imageSha256))
          invalid("The file digest and the boxes disagree about whether the picture changed");
        if (output.filledPixelCount !== output.boxPixelCount)
          invalid("The fill did not cover every pixel of every box");
        if (output.changedPixelCount > output.boxPixelCount)
          invalid("More pixels changed than there were pixels inside the boxes");
        if (output.changedPixelCount > 0 !== output.boxCount > 0)
          invalid("A box that changed no pixel is a value the picture still shows");
        if (output.boxPixelCount !== page2.boxes.reduce((sum, box2) => sum + bboxArea(box2.bbox), 0))
          invalid("The painted area is the sum of the box areas");
        if (output.outsideChangedPixelCount !== 0)
          invalid("A box may not be a licence to touch the pixels around it");
        totals.paintedPageCount += output.boxCount > 0 ? 1 : 0;
        totals.unchangedPageCount += output.boxCount > 0 ? 0 : 1;
        totals.boxPixelCount += output.boxPixelCount;
        totals.changedPixelCount += output.changedPixelCount;
        totals.filledPixelCount += output.filledPixelCount;
        totals.outsideChangedPixelCount += output.outsideChangedPixelCount;
      }
    });
  }
  const stats = preview.stats;
  for (const [key, value] of [
    ["materialCount", preview.materials.length],
    ["pageCount", totals.pageCount],
    ["blockCount", totals.blocks],
    ["occurrenceCount", totals.occurrences],
    ["placedOccurrenceCount", totals.placed],
    ["blockingCount", preview.blockingRowIds.length],
    ["boxCount", totals.boxCount],
    ["coveredOccurrenceCount", totals.covered],
    ["plannedBoxPixelCount", totals.plannedBoxPixelCount],
    ["outputPageCount", totals.outputPageCount],
    ["paintedPageCount", totals.paintedPageCount],
    ["unchangedPageCount", totals.unchangedPageCount],
    ["refusedPageCount", totals.refusedPageCount],
    ["boxPixelCount", totals.boxPixelCount],
    ["changedPixelCount", totals.changedPixelCount],
    ["filledPixelCount", totals.filledPixelCount],
    ["outsideChangedPixelCount", totals.outsideChangedPixelCount]
  ])
    if (stats[key] !== value) invalid(`The statistic ${key} disagrees with the contents it counts`);
  if (stats.coveredOccurrenceCount !== stats.occurrenceCount)
    invalid("An occurrence with no box is a value the picture still shows");
  if (totals.outputPageCount + totals.refusedPageCount !== totals.pageCount)
    invalid("Every page is either produced or withheld");
  if (totals.paintedPageCount + totals.unchangedPageCount !== totals.outputPageCount)
    invalid("Every produced page either was painted or was handed back untouched");
  if (!preview.publishable && stats.outputPageCount !== 0)
    invalid("A case that cannot be published produces no page");
  const wantedArea = preview.materials.reduce((sum, material2) => sum + material2.pages.reduce((pageSum, page2) => pageSum + page2.boxes.reduce((boxSum, box2) => boxSum + bboxArea(box2.bbox), 0), 0), 0);
  if (stats.plannedBoxPixelCount !== wantedArea)
    invalid("The planned area is not the area of the boxes that were planned");
  if (stats.plannedBoxPixelCount < stats.boxPixelCount)
    invalid("More pixels were painted than were planned to be painted");
  if (preview.publishable && stats.plannedBoxPixelCount !== stats.boxPixelCount)
    invalid("A publishable document paints every box it planned");
  if (preview.publishable && stats.refusedPageCount !== 0)
    invalid("A publishable document withholds no page");
});
strictObject({
  schemaVersion: literal(1),
  regionVersion: literal(SENSITIVE_REGIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  reviewVersion: literal(SENSITIVE_REVIEW_VERSION),
  fill: sensitiveRegionFillSchema,
  codes: array(sensitiveRegionCodeSchema).min(1),
  guardCodes: array(sensitiveRegionCodeSchema).min(1),
  maxPages: literal(SENSITIVE_REGION_MAX_PAGES),
  maxSide: literal(SENSITIVE_REGION_MAX_SIDE),
  maxPixels: literal(SENSITIVE_REGION_MAX_PIXELS),
  maxBlocksPerPage: literal(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  maxDocuments: literal(SENSITIVE_REGION_MAX_DOCUMENTS),
  maxImageBytes: literal(SENSITIVE_REGION_MAX_IMAGE_BYTES),
  maxText: literal(SENSITIVE_REGION_MAX_TEXT),
  // Pinned as a literal rather than checked for being a string: a pin that only
  // asked "is this text" would let the engine's pattern and the validator's drift
  // apart while both still parsed.
  blockIdPattern: literal(SENSITIVE_REGION_BLOCK_ID_PATTERN),
  categoryIds: array(sensitiveCategoryIdSchema).min(1)
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.join() === right.join();
  if (!same(contract.codes, sensitiveRegionCodeSchema.options))
    invalid("The pin omits a refusal code");
  if (!same(contract.guardCodes, SENSITIVE_REGION_GUARD_CODES))
    invalid("The pin disagrees about which refusals are guards");
  if (!same(contract.categoryIds, sensitiveCategoryIdSchema.options))
    invalid("The pin omits a category, or names one resolution does not know");
  if (!contract.guardCodes.every((code) => sensitiveRegionCodeSchema.options.includes(code)))
    invalid("A guard that is not a code is not a guard");
  if (contract.guardCodes.length >= contract.codes.length)
    invalid('If every refusal were a guard, "no well-formed case raises one" would say nothing');
  if (contract.fill.join() !== SENSITIVE_REGION_FILL.join())
    invalid("The fill is not the declared one");
});
({
  guardCodes: [...SENSITIVE_REGION_GUARD_CODES],
  categoryIds: [...sensitiveCategoryIdSchema.options]
});
const FINAL_REGIONS_VERSION = "sensitive-final-regions-v1";
const sha$2 = string().regex(/^[0-9a-f]{64}$/);
const docId = string().min(1).max(64).regex(/^[A-Za-z0-9_.-]+$/);
const rowId = string().min(3).max(150).regex(/^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$/);
const ruleId = string().regex(/^rule-\d{6}$/);
const blockId = string().regex(/^p\d{4}-b\d{4}$/);
const coordinate = number().int().min(0).max(SENSITIVE_REGION_MAX_SIDE);
const bbox = tuple([coordinate, coordinate, coordinate, coordinate]);
const fill = tuple([literal(0), literal(0), literal(0), literal(255)]);
const box = strictObject({
  blockId,
  page: number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  bbox,
  fill,
  rowIds: array(rowId).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE),
  ruleIds: array(ruleId).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE)
}).refine(
  (value) => value.rowIds.length + value.ruleIds.length > 0,
  "A final box must name a standing decision or manual rule"
);
const page$1 = strictObject({
  page: number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES),
  width: number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  height: number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  imageSha256: sha$2,
  boxes: array(box).max(SENSITIVE_REGION_MAX_BLOCKS_PER_PAGE)
});
const material = strictObject({
  documentId: docId,
  pages: array(page$1).min(1).max(SENSITIVE_REGION_MAX_PAGES)
});
const finalRegionPlanSchema = strictObject({
  finalRegionVersion: literal(FINAL_REGIONS_VERSION),
  resolutionVersion: literal(SENSITIVE_RESOLUTION_VERSION),
  sourceDigest: sha$2,
  resolutionDigest: sha$2,
  decisionDigest: sha$2,
  manualDigest: sha$2,
  contextDigest: sha$2,
  planDigest: sha$2,
  fill,
  publishable: boolean(),
  blockers: array(_enum(["UNRESOLVED_CONFLICT", "UNDECIDED"])).max(2),
  materials: array(material).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS)
}).superRefine((value, ctx) => {
  const issue2 = (message) => ctx.addIssue({ code: "custom", message });
  if (value.publishable !== (value.blockers.length === 0) || new Set(value.blockers).size !== value.blockers.length)
    issue2("Blockers and publishability disagree");
  const documents = /* @__PURE__ */ new Set();
  for (const item of value.materials) {
    if (documents.has(item.documentId)) issue2("Duplicate document");
    documents.add(item.documentId);
    for (const [index, onePage] of item.pages.entries()) {
      if (onePage.page !== index + 1 || onePage.width * onePage.height > SENSITIVE_REGION_MAX_PIXELS)
        issue2("Invalid page sequence or geometry");
      const blocks = /* @__PURE__ */ new Set();
      for (const oneBox of onePage.boxes) {
        const [left, top, right, bottom] = oneBox.bbox;
        if (oneBox.page !== onePage.page || !oneBox.blockId.startsWith(`p${String(onePage.page).padStart(4, "0")}-`) || left >= right || top >= bottom || right > onePage.width || bottom > onePage.height)
          issue2("Box is outside its OCR page");
        if (blocks.has(oneBox.blockId)) issue2("Duplicate OCR block box");
        blocks.add(oneBox.blockId);
        if (new Set(oneBox.rowIds).size !== oneBox.rowIds.length || new Set(oneBox.ruleIds).size !== oneBox.ruleIds.length)
          issue2("Duplicate box origin");
      }
    }
  }
});
const sha$1 = string().regex(/^[0-9a-f]{64}$/);
const documentId$1 = string().min(1).max(64).regex(/^[A-Za-z0-9_.-]+$/);
const page = number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES);
const count = number().int().min(0).max(SENSITIVE_REGION_MAX_PIXELS * 2e3);
const workerPageBase = strictObject({
  documentId: documentId$1,
  page,
  name: string().regex(/^page-\d{4}-\d{4}\.png$/),
  bytes: number().int().min(1).max(SENSITIVE_REGION_MAX_OUTPUT_BYTES),
  sha256: sha$1,
  boxCount: number().int().min(0).max(2e3),
  boxPixelCount: count,
  changedPixelCount: count,
  filledPixelCount: count,
  outsideChangedPixelCount: literal(0),
  inputPixelSha256: sha$1,
  outputPixelSha256: sha$1,
  reencoded: boolean()
});
const checkPaintStats = (value, context) => {
  if (value.boxCount > 0 !== value.reencoded || value.boxCount > 0 !== value.changedPixelCount > 0 || value.changedPixelCount > value.boxPixelCount || value.filledPixelCount !== value.boxPixelCount || value.boxCount === 0 && value.inputPixelSha256 !== value.outputPixelSha256 || value.boxCount > 0 && value.inputPixelSha256 === value.outputPixelSha256)
    context.addIssue({ code: "custom", message: "Paint statistics disagree" });
};
const workerPage = workerPageBase.superRefine(checkPaintStats);
strictObject({
  planDigest: sha$1,
  contextDigest: sha$1,
  pages: array(workerPage).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES)
});
const manifestPage = workerPageBase.omit({ name: true }).extend({
  width: number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  height: number().int().min(1).max(SENSITIVE_REGION_MAX_SIDE),
  sourceSha256: sha$1
}).superRefine(checkPaintStats);
const regionManifestSchema = strictObject({
  version: literal("region-manifest-v1"),
  workspaceId: uuidSchema,
  planDigest: sha$1,
  contextDigest: sha$1,
  pages: array(manifestPage).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS * SENSITIVE_REGION_MAX_PAGES),
  renderDigest: sha$1
});
const regionRenderResultSchema = regionManifestSchema.omit({ version: true, workspaceId: true });
const regionPageResultSchema = strictObject({
  documentId: documentId$1,
  page,
  renderDigest: sha$1,
  sha256: sha$1,
  bytes: number().int().min(1).max(SENSITIVE_REGION_MAX_OUTPUT_BYTES),
  image: string().min(1).max(Math.ceil(SENSITIVE_REGION_MAX_OUTPUT_BYTES / 3) * 4)
});
const REVIEW_READINESS_BLOCKERS = [
  "POLICY_SCAN_STALE",
  "SCAN_RESOLUTION_STALE",
  "OCR_SOURCE_CHANGED",
  "MANUAL_SPAN_SPLIT",
  "UNRESOLVED_CONFLICT",
  "UNDECIDED",
  "PREVIEW_NOT_CONFIRMED",
  "PREVIEW_STALE",
  "IMAGE_NOT_RENDERED",
  "IMAGE_STALE"
];
const reviewReadinessBlockerSchema = _enum(REVIEW_READINESS_BLOCKERS);
const sha = string().regex(/^[a-f0-9]{64}$/);
const reviewReadinessSchema = strictObject({
  ready: boolean(),
  contextDigest: sha,
  previewDigest: sha,
  renderDigest: sha.nullable(),
  blockers: array(reviewReadinessBlockerSchema).max(REVIEW_READINESS_BLOCKERS.length)
}).superRefine((view, ctx) => {
  if (view.ready !== (view.blockers.length === 0) || view.blockers.some((blocker, index) => index > 0 && REVIEW_READINESS_BLOCKERS.indexOf(blocker) <= REVIEW_READINESS_BLOCKERS.indexOf(view.blockers[index - 1])))
    ctx.addIssue({ code: "custom", message: "Readiness and ordered blockers disagree" });
});
const previewConfirmationSchema = strictObject({
  previewDigest: sha,
  contextDigest: sha,
  renderDigest: sha
});
const caseChannel = "case-redactor:case:v1";
const CASE_CHANNEL_ACTIONS = [
  "policy.catalog",
  "policy.get",
  "policy.set",
  "scan.run",
  "scan.receipt",
  "resolve.run",
  "resolve.receipt",
  "resolve.decide",
  "vault.seal",
  "vault.status",
  "vault.verify",
  "review.list",
  "review.preview",
  "review.decide",
  "decisions.state",
  "review.snapshot",
  "batch.plan",
  "batch.apply",
  "manual.plan",
  "manual.apply",
  "manual.revoke",
  "manual.state",
  "region.plan",
  "region.final-plan",
  "region.render",
  "region.page",
  "review.readiness",
  "review.confirm-preview",
  "task.status"
];
_enum(CASE_CHANNEL_ACTIONS);
const clientTokenSchema = uuidSchema;
const digestSchema = string().regex(/^[0-9a-f]{64}$/);
const caseWorkspaceIdSchema = string().min(1).max(64).regex(/^[A-Za-z0-9_.-]+$/);
const CASE_NEW_ERROR_MESSAGES = Object.freeze({
  SENSITIVE_POLICY_STALE: "脱敏类别设置已被改动，请重新读取后再提交。",
  SENSITIVE_SCAN_STALE: "扫描回执与提交时读到的不一致，请重新扫描后再提交。",
  SENSITIVE_RESOLUTION_STALE: "跨文件解析回执已被改动，请重新解析后再提交。",
  SENSITIVE_VAULT_KEY_UNAVAILABLE: "案件主秘密当前在应用内不可得，未封存映射——这是具名拒绝，不是空回执。",
  SENSITIVE_DECISION_STALE: "复核决定已被改动，请重新读取后再提交。",
  SENSITIVE_REVIEW_CONTEXT_STALE: "复核清单或替换结果已变化，请重新读取全案后再提交。",
  SENSITIVE_MANUAL_RULE_UNKNOWN: "要撤销的人工规则不在生效列表中。",
  SENSITIVE_REGION_STALE: "图片区域计划已被改动，请重新生成计划后再出图。",
  DUPLICATE_IN_FLIGHT: "同一次确认正在处理中，请等待它结束而不是重新提交。",
  IDEMPOTENCY_TOKEN_REUSED: "此确认标识已用于另一次内容不同的操作，请重新发起一次新的确认。",
  IDEMPOTENCY_DIVERGENCE: "保存的处理结果与它的摘要不一致，已停止返回结果。",
  IDEMPOTENCY_ABANDONED: "上一次受理并未施加到案件上，可以用同一次确认重新提交。",
  IDEMPOTENCY_INDETERMINATE: "上一次受理是否已经施加无法判定，已阻止此操作的后续请求，需人工确认后处理。",
  IDEMPOTENCY_RESULT_UNAVAILABLE: "此次确认已判定为已施加，但保存的结果不可用，不能按当前产物重算后顶替。",
  IDEMPOTENCY_LIMIT: "本案的确认记录已达上限，需人工处理后才能继续提交写操作。",
  IDEMPOTENCY_LEDGER_INVALID: "确认台账不可解析或最后一行不完整，已停止此操作的读写，不做自动截断。",
  SENSITIVE_SIGN_LEDGER_TRUNCATED: "签署台账最后一行不完整（崩溃留下的半行），需先按恢复流程处置。",
  WORKSPACE_DRAINING: "正在切换案件，暂不接受新的写请求。"
});
Object.freeze(Object.keys(CASE_NEW_ERROR_MESSAGES));
const REUSED_FROM_IPC = [
  "INVALID_REQUEST",
  "UNSUPPORTED_VERSION",
  "UNKNOWN_METHOD",
  "FORBIDDEN",
  "INVALID_RESPONSE",
  "INTERNAL_ERROR",
  "CANCELLED",
  "TIMEOUT",
  "DUPLICATE_REQUEST",
  "RESOURCE_LIMIT",
  "ISOLATION_REQUIRED"
];
const caseErrorMessages = Object.freeze({
  ...Object.fromEntries(REUSED_FROM_IPC.map((code) => [code, ERROR_MESSAGES[code]])),
  // The whole workspace family, not two of its members.  `handle`'s catch returns
  // `error.code` for a `WorkspaceError`, so *any* code that vocabulary carries can leave
  // through this channel - and the two that were listed here were the two somebody had
  // already met.  Measured 2026-09-22: twenty-four of the thirty-eight workspace codes were
  // not admitted, `BUSY` among them, so a busy write answered by Main came back to the
  // lawyer as INVALID_RESPONSE ("响应格式不符合约定") instead of "工作区正在处理另一项操作".
  // Spreading the map keeps each code's own sentence and its own owner: this is the reuse
  // the two entries above were already doing, extended to the rest of its family.
  ...workspaceMessages,
  ...sensitivePolicyMessages,
  ...sensitiveResolutionMessages,
  ...sensitiveVaultMessages,
  // The passphrase record's six names.  They are here rather than in
  // `casePassthroughCodeSchema` because in this step Main is the party that owns
  // the record (§3.4.2.1), so "the record is missing", "the record is unsupported"
  // and "the record is damaged" are refusals this channel raises itself - and a
  // refusal with no message would reach the lawyer as a bare identifier.
  ...sensitivePassphraseMessages,
  ...CASE_NEW_ERROR_MESSAGES,
  // WB-03's three domains.  The codes are in `casePassthroughCodeSchema`
  // (they are not new), but this table is what turns a code into the sentence a
  // lawyer reads, and a refusal with no message reaches them as a bare
  // identifier.  Listing them here does not make them "new": this map is
  // `Object.keys`-derived and its own set is not the thing §4.3.1 pins.
  ...sensitiveReviewMessages,
  ...sensitivePreviewMessages,
  ...sensitiveDecisionMessages,
  ...sensitiveBatchMessages,
  ...sensitiveManualMessages,
  ...sensitiveRegionMessages,
  SENSITIVE_REGION_EXPORT_UNAVAILABLE: "图片安全导出尚未接通，不能生成或发布图片材料。",
  SENSITIVE_REGION_SOURCE_UNAVAILABLE: "本案缺少可与解析回执核对的 OCR 页图来源，不能规划图片区域。",
  SENSITIVE_REGION_OUTPUT_INVALID: "安全图片产物与计划或收据不符，拒绝提交。",
  SENSITIVE_REGION_MANIFEST_TAMPERED: "安全图片清单或页面损坏，拒绝读取或复核。"
});
const caseOwnedCodeSchema = _enum(Object.keys(caseErrorMessages));
const casePassthroughCodeSchema = union([
  sensitiveScanCodeSchema,
  sensitivePolicyCodeSchema,
  sensitiveResolutionCodeSchema,
  sensitiveVaultCodeSchema,
  sensitiveReviewCodeSchema,
  sensitivePreviewCodeSchema,
  sensitiveDecisionCodeSchema,
  sensitiveBatchCodeSchema,
  sensitiveManualCodeSchema.exclude(["SENSITIVE_MANUAL_RULE_UNKNOWN"]),
  sensitiveRegionCodeSchema
]);
const caseErrorCodeSchema = union([caseOwnedCodeSchema, casePassthroughCodeSchema]);
const caseErrorSchema = strictObject({
  code: caseErrorCodeSchema,
  message: string().min(1).max(200),
  operationId: uuidSchema.optional()
});
const caseTaskStateSchema = _enum(["queued", "running", "succeeded", "failed", "cancelled", "unknown"]);
const caseTaskStageSchema = _enum([
  "starting",
  "checking",
  "converting",
  "sampling",
  "loading-model",
  "ready",
  "rendering",
  "recognizing",
  "writing",
  "complete"
]);
const caseTaskRecordSchema = strictObject({
  requestId: uuidSchema,
  action: string().min(1).max(64),
  workspaceId: caseWorkspaceIdSchema.nullable(),
  state: caseTaskStateSchema,
  stage: caseTaskStageSchema.nullable(),
  percent: number().int().min(0).max(100),
  startedAt: number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  endedAt: number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  code: string().min(1).max(64).nullable(),
  operationId: uuidSchema.optional()
});
const CASE_SCAN_TIMEOUT_MAX_MS = 18e5;
const base$1 = { protocolVersion: literal(1), requestId: uuidSchema };
const caseRequestSchema = discriminatedUnion("action", [
  // 1. policy.catalog - no workspaceId: the catalogue is static.
  strictObject({ ...base$1, action: literal("policy.catalog") }),
  // 2. policy.get
  strictObject({ ...base$1, action: literal("policy.get"), workspaceId: caseWorkspaceIdSchema }),
  // 3. policy.set - writes, so it carries what it read and its intent token.
  strictObject({
    ...base$1,
    action: literal("policy.set"),
    workspaceId: caseWorkspaceIdSchema,
    policy: sensitivePolicySchema,
    expectedPolicyDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  // 4. scan.run
  strictObject({
    ...base$1,
    action: literal("scan.run"),
    workspaceId: caseWorkspaceIdSchema,
    policyDigest: digestSchema,
    materialIds: array(uuidSchema).min(1).max(1e4).optional(),
    timeoutMs: number().int().min(1).max(CASE_SCAN_TIMEOUT_MAX_MS),
    clientToken: clientTokenSchema
  }),
  // 5. scan.receipt - "not scanned yet" is not an error, so no failure branch.
  strictObject({ ...base$1, action: literal("scan.receipt"), workspaceId: caseWorkspaceIdSchema }),
  // 6. resolve.run
  strictObject({
    ...base$1,
    action: literal("resolve.run"),
    workspaceId: caseWorkspaceIdSchema,
    scanReceiptDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  // Read the committed grouping after a process restart. Re-running resolve.run
  // would replace a lawyer's newer resolve.decide receipt in the same slot.
  strictObject({ ...base$1, action: literal("resolve.receipt"), workspaceId: caseWorkspaceIdSchema }),
  // 7. vault.seal
  strictObject({
    ...base$1,
    action: literal("vault.seal"),
    workspaceId: caseWorkspaceIdSchema,
    resolutionDigest: digestSchema,
    clientToken: clientTokenSchema,
    createOnly: literal(true).optional()
  }),
  strictObject({ ...base$1, action: literal("vault.status"), workspaceId: caseWorkspaceIdSchema }),
  // 8. task.status - the queried action's id is `targetRequestId`.  The envelope's
  //    `requestId` is this query's own id; the two must not share a name, or
  //    "poll a task" and "replay a request" become indistinguishable.
  strictObject({
    ...base$1,
    action: literal("task.status"),
    workspaceId: caseWorkspaceIdSchema.nullable(),
    targetRequestId: uuidSchema
  }),
  // ---- WB-03: the review family's reads -------------------------------------
  // 9. review.list - the filtered occurrence list.  The selector is absent or
  //    present; an absent axis means unconstrained and a present one must name at
  //    least one value, which is the selector contract's own rule rather than a
  //    second one stated here.
  strictObject({
    ...base$1,
    action: literal("review.list"),
    workspaceId: caseWorkspaceIdSchema,
    selector: sensitiveReviewSelectorSchema.optional()
  }),
  // 10. review.preview - the two-pane (or three-pane) comparison of the case's
  //     own text against the receipt's occurrences.
  //
  //     The request carries no `documentId`, and that is a correction rather than
  //     an omission: §4.2.1's row for this action lists one, and the projection
  //     cannot honour it.  `buildSensitivePreview` refuses when *any* row's
  //     document is missing from the documents it is handed, so narrowing the
  //     list would refuse every case that has more than one document - and
  //     §4.2.4's premise is that no response shape is rewritten for a request's
  //     convenience.  Accepting the field and answering about the whole case would
  //     be worse than refusing it: the lawyer would have asked about one document
  //     and been shown another.  Which document a reader is looking at is a
  //     renderer concern, and the response carries them all.
  strictObject({
    ...base$1,
    action: literal("review.preview"),
    workspaceId: caseWorkspaceIdSchema,
    layout: sensitivePreviewLayoutSchema.default(SENSITIVE_PREVIEW_DEFAULT_LAYOUT)
  }),
  // 11. decisions.state - the trail folded into a state.  No arguments: the
  //     response carries `readyToPublish`, which is the reading that makes
  //     "unresolved conflicts block publication" checkable without a second rule.
  strictObject({ ...base$1, action: literal("decisions.state"), workspaceId: caseWorkspaceIdSchema }),
  // 15a. review.snapshot - the same two readings as `decisions.state` and `review.list`,
  //      but taken inside **one** case lock so that they describe one moment.  Two requests
  //      cannot be made to agree by comparing their answers: a regrouping can leave row ids,
  //      entity ids and risk untouched while the substitution changes, and a decision can
  //      change while all three stay the same.
  strictObject({ ...base$1, action: literal("review.snapshot"), workspaceId: caseWorkspaceIdSchema }),
  // 12. review.decide - one act on one occurrence.
  //
  //     Two of §4.2.1's request fields are not here, and both omissions are
  //     corrections with a reason rather than trimming:
  //       * `valueDigest` is a reading the case's salt produces, and the salt may
  //         not enter the renderer (D8) - so the only legitimate caller could not
  //         fill it.  The binding it was meant to give is already enforced where
  //         it can be: every record carries the value digest Main computed, and
  //         `replayDecisions` re-derives it from the row on every read.
  //       * `revokes` *is* here, and §4.2.1's row omits it: `appendDecision`
  //         requires the sequence number a revoke withdraws, and a revoke that
  //         could not name it would be unexpressible rather than merely unchecked.
  //     `actor` is here too: it is the one thing about a decision this layer cannot
  //     derive, and the trail records who made it.  `at` is not, because Main owns
  //     the clock that stamps the record.
  strictObject({
    ...base$1,
    action: literal("review.decide"),
    workspaceId: caseWorkspaceIdSchema,
    kind: _enum(SENSITIVE_DECISION_KINDS),
    rowId: sensitiveDecisionRowIdSchema,
    token: sensitiveDecisionTokenSchema.nullable().optional(),
    revokes: number().int().min(1).max(2e4).nullable().optional(),
    actor: sensitiveDecisionActorSchema,
    expectedDecisionDigest: digestSchema,
    reviewContextDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  // 13. batch.plan - what the act would change, enumerated, writing nothing.  Its
  //     request is the batch contract's own, spread rather than restated.
  strictObject({
    ...base$1,
    action: literal("batch.plan"),
    workspaceId: caseWorkspaceIdSchema,
    ...sensitiveBatchRequestSchema.shape
  }),
  // 14. batch.apply - the same act, confirmed against the digest of the plan that
  //     was read.
  strictObject({
    ...base$1,
    action: literal("batch.apply"),
    workspaceId: caseWorkspaceIdSchema,
    ...sensitiveBatchRequestSchema.shape,
    scopeDigest: digestSchema,
    actor: sensitiveDecisionActorSchema,
    expectedDecisionDigest: digestSchema,
    reviewContextDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  strictObject({
    ...base$1,
    action: literal("manual.plan"),
    workspaceId: caseWorkspaceIdSchema,
    ...sensitiveManualRequestSchema.shape
  }),
  strictObject({
    ...base$1,
    action: literal("manual.apply"),
    workspaceId: caseWorkspaceIdSchema,
    ...sensitiveManualRequestSchema.shape,
    scopeDigest: digestSchema,
    actor: sensitiveDecisionActorSchema,
    clientToken: clientTokenSchema
  }),
  strictObject({
    ...base$1,
    action: literal("manual.revoke"),
    workspaceId: caseWorkspaceIdSchema,
    ruleId: string().regex(/^rule-\d{6}$/),
    actor: sensitiveDecisionActorSchema,
    clientToken: clientTokenSchema
  }),
  strictObject({ ...base$1, action: literal("manual.state"), workspaceId: caseWorkspaceIdSchema }),
  strictObject({ ...base$1, action: literal("region.plan"), workspaceId: caseWorkspaceIdSchema }),
  strictObject({ ...base$1, action: literal("region.final-plan"), workspaceId: caseWorkspaceIdSchema }),
  strictObject({
    ...base$1,
    action: literal("region.render"),
    workspaceId: caseWorkspaceIdSchema,
    planDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  strictObject({
    ...base$1,
    action: literal("region.page"),
    workspaceId: caseWorkspaceIdSchema,
    renderDigest: digestSchema,
    documentId: sensitiveRegionDocumentIdSchema,
    page: number().int().min(1).max(SENSITIVE_REGION_MAX_PAGES)
  }),
  strictObject({
    ...base$1,
    action: literal("review.readiness"),
    workspaceId: caseWorkspaceIdSchema,
    expectedPreviewDigest: digestSchema.nullable()
  }),
  strictObject({
    ...base$1,
    action: literal("review.confirm-preview"),
    workspaceId: caseWorkspaceIdSchema,
    expectedPreviewDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  // 15. resolve.decide - the lawyer's own partition, run through the engine and
  //     committed as the case's new resolution receipt.
  //
  //     §4.2.1's row describes the request as "one `partition` per category", and
  //     the field is an *array* of them: the category is not named here because
  //     `decideSensitiveDecisions` derives it from the mentions a cluster lists,
  //     and a request that also named it could name a category its own clusters do
  //     not belong to - two answers to one question, with nothing to say which was
  //     meant.  The decision shape is the resolution contract's own, imported
  //     rather than restated for the same reason every other shape is.
  //
  //     `expectedResolutionDigest` is the grouping this re-groups.  It is not
  //     decoration: a decision placed against a superseded receipt would land on
  //     rows that no longer hold what the lawyer saw, which is exactly what §4.9.1
  //     forbids.
  strictObject({
    ...base$1,
    action: literal("resolve.decide"),
    workspaceId: caseWorkspaceIdSchema,
    decisions: array(sensitiveResolutionDecisionSchema).max(512),
    expectedResolutionDigest: digestSchema,
    clientToken: clientTokenSchema
  })
]);
const casePolicyViewSchema = strictObject({
  policy: sensitivePolicySchema,
  revision: number().int().min(1).max(99999999),
  policyDigest: digestSchema
});
const casePolicyWriteSchema = strictObject({
  revision: number().int().min(1).max(99999999),
  policyDigest: digestSchema
});
const caseScanRunResultSchema = strictObject({ ...caseScanReceiptFields, policyDigest: digestSchema });
const caseScanReceiptViewSchema = strictObject({
  receipt: caseScanReceiptSchema.nullable(),
  stale: boolean()
});
const caseVaultStatusSchema = strictObject({
  state: _enum(["missing", "ready", "invalid"]),
  resolutionDigest: digestSchema.nullable()
});
const caseReviewSnapshotSchema = strictObject({
  decision: sensitiveDecisionViewSchema,
  listing: sensitiveReviewViewSchema
});
const caseResultSchema = union([
  sensitiveCategoryCatalogSchema,
  casePolicyViewSchema,
  casePolicyWriteSchema,
  caseScanRunResultSchema,
  caseScanReceiptViewSchema,
  sensitiveResolutionReceiptSchema,
  sensitiveVaultReceiptSchema,
  caseVaultStatusSchema,
  caseTaskRecordSchema,
  // WB-03 adds no shape: each of these three is the review family's own contract,
  // imported and handed on unchanged (§4.2.4 - "do not rewrite any response
  // shape" is this design's premise, not a preference).
  sensitiveReviewViewSchema,
  sensitivePreviewSchema,
  sensitiveDecisionViewSchema,
  // The snapshot answers with both readings at once; each member is the shape its own
  // action already answers with, imported rather than restated.
  caseReviewSnapshotSchema,
  // The write pair answers with the folded state and, for a plan, the plan's own
  // shape.  `batch.plan` writes nothing, so its answer is the plan the caller will
  // hand back to `batch.apply` - including the `scopeDigest` that names it.
  sensitiveBatchPlanSchema,
  sensitiveManualPlanSchema,
  sensitiveManualDraftSchema,
  sensitiveRegionPlanSchema,
  finalRegionPlanSchema,
  regionRenderResultSchema,
  regionPageResultSchema,
  reviewReadinessSchema,
  previewConfirmationSchema
]);
const caseResponseSchema = discriminatedUnion("ok", [
  strictObject({ ...base$1, ok: literal(true), result: caseResultSchema }),
  strictObject({
    protocolVersion: literal(1),
    requestId: uuidSchema.nullable(),
    ok: literal(false),
    error: caseErrorSchema
  })
]);
function matchesCaseResponse(input, response) {
  if (response.requestId !== input.requestId) return false;
  if (!response.ok) return true;
  const result = response.result;
  switch (input.action) {
    case "policy.catalog":
      return sensitiveCategoryCatalogSchema.safeParse(result).success;
    case "policy.get":
      return casePolicyViewSchema.safeParse(result).success;
    case "policy.set":
      return casePolicyWriteSchema.safeParse(result).success;
    case "scan.run":
      return caseScanRunResultSchema.safeParse(result).success;
    case "scan.receipt":
      return caseScanReceiptViewSchema.safeParse(result).success;
    case "resolve.run":
      return sensitiveResolutionReceiptSchema.safeParse(result).success;
    case "resolve.receipt":
      return sensitiveResolutionReceiptSchema.safeParse(result).success;
    case "resolve.decide":
      return sensitiveResolutionReceiptSchema.safeParse(result).success;
    case "vault.seal":
      return sensitiveVaultReceiptSchema.safeParse(result).success;
    case "vault.status":
      return caseVaultStatusSchema.safeParse(result).success;
    case "task.status": {
      const record2 = caseTaskRecordSchema.safeParse(result);
      if (!record2.success) return false;
      return record2.data.requestId === input.targetRequestId && (input.workspaceId === null || record2.data.workspaceId === input.workspaceId);
    }
    // WB-03.  The same one-line rule as the rest: the payload has to be the
    // shape *this* action answers with, so a decision view arriving for a
    // `review.list` is refused in both directions.
    case "review.list":
      return sensitiveReviewViewSchema.safeParse(result).success;
    case "review.preview":
      return sensitivePreviewSchema.safeParse(result).success;
    case "decisions.state":
      return sensitiveDecisionViewSchema.safeParse(result).success;
    case "review.snapshot":
      return caseReviewSnapshotSchema.safeParse(result).success;
    case "review.decide":
      return sensitiveDecisionViewSchema.safeParse(result).success;
    case "batch.plan":
      return sensitiveBatchPlanSchema.safeParse(result).success;
    case "batch.apply":
      return sensitiveDecisionViewSchema.safeParse(result).success;
    case "manual.plan":
      return sensitiveManualPlanSchema.safeParse(result).success;
    case "manual.apply":
    case "manual.revoke":
    case "manual.state":
      return sensitiveManualDraftSchema.safeParse(result).success;
    case "region.plan":
      return sensitiveRegionPlanSchema.safeParse(result).success;
    case "region.final-plan":
      return finalRegionPlanSchema.safeParse(result).success;
    case "region.render":
      return regionRenderResultSchema.safeParse(result).success;
    case "region.page":
      return regionPageResultSchema.safeParse(result).success;
    case "review.readiness":
      return reviewReadinessSchema.safeParse(result).success;
    case "review.confirm-preview": {
      const confirmed = previewConfirmationSchema.safeParse(result);
      return confirmed.success && confirmed.data.previewDigest === input.expectedPreviewDigest;
    }
  }
}
function caseFailure(requestId, code, message, operationId) {
  return {
    protocolVersion: 1,
    requestId,
    ok: false,
    error: {
      code,
      message: message ?? caseErrorMessages[code] ?? code,
      ...{}
    }
  };
}
function createCaseBridge(invoke) {
  return Object.freeze({ request: async (raw) => {
    const parsed = caseRequestSchema.safeParse(raw);
    if (!parsed.success) return caseFailure(correlationId(raw), "INVALID_REQUEST");
    try {
      const response = caseResponseSchema.safeParse(await invoke(caseChannel, parsed.data));
      if (!response.success || !matchesCaseResponse(parsed.data, response.data)) {
        return caseFailure(parsed.data.requestId, "INVALID_RESPONSE");
      }
      return response.data;
    } catch {
      return caseFailure(parsed.data.requestId, "INTERNAL_ERROR");
    }
  } });
}
const handle = (max) => string().min(1).max(max).refine((text) => !!text.trim() && /^(?:[A-Za-z0-9._:-]|\[已屏蔽\])+$/u.test(text));
const auditEntryViewSchema = strictObject({
  entryVersion: literal(SENSITIVE_AUDIT_ENTRY_VERSION),
  caseId: string().min(1).max(64),
  actor: handle(64),
  action: _enum(SENSITIVE_AUDIT_ACTIONS),
  outcome: _enum(SENSITIVE_AUDIT_OUTCOMES),
  occurredAt: string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/u),
  correlationId: handle(64).refine((text) => /^[A-Za-z0-9._-]+$/u.test(text.replaceAll("[已屏蔽]", "A"))),
  objectId: handle(128).nullable(),
  categoryId: sensitiveCategoryIdSchema.nullable(),
  recordCount: number().int().min(0).max(1e5).nullable(),
  redactedCount: number().int().min(0).max(1e5),
  redactionLabels: array(_enum([...SENSITIVE_AUDIT_STRUCTURAL_LABELS, ...SENSITIVE_VAULT_SECRET_LABELS, "opaque-token"])).max(8),
  entryDigest: string().regex(/^[a-f0-9]{32}$/u)
}).superRefine((entry, ctx) => {
  if (entry.redactionLabels.join("|") !== [...new Set(entry.redactionLabels)].sort().join("|") || !!entry.redactedCount !== !!entry.redactionLabels.length)
    ctx.addIssue({ code: "custom", message: "Audit redaction metadata mismatch" });
});
const auditReadViewSchema = strictObject({
  entries: array(auditEntryViewSchema).max(100),
  total: number().int().min(0).max(1e4),
  truncated: boolean()
}).superRefine((view, ctx) => {
  if (view.total < view.entries.length || view.truncated !== view.total > view.entries.length)
    ctx.addIssue({ code: "custom", message: "Audit count mismatch" });
});
const auditVerifyViewSchema = strictObject({
  ok: boolean(),
  claims: strictObject({ tokens: boolean().nullable(), envelope: boolean().nullable(), binding: boolean().nullable() }),
  issues: array(_enum(SENSITIVE_INTEGRITY_ISSUE_CODES)).max(4096)
}).superRefine((view, ctx) => {
  if (view.ok !== Object.values(view.claims).every((claim2) => claim2 !== false) || new Set(view.issues).size !== view.issues.length)
    ctx.addIssue({ code: "custom", message: "Mapping verification claim mismatch" });
});
const projectionId = string().regex(/^[A-Za-z0-9_.-]{1,128}$/u);
strictObject({
  entityId: projectionId,
  categoryId: projectionId.max(64),
  token: string().max(40),
  ordinal: number().int().min(0).max(2147483647).nullable()
});
strictObject({
  documentId: projectionId,
  findings: array(strictObject({ entityId: projectionId.nullable(), suggestedToken: string().max(40).nullable() })).max(2e4)
});
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const publishedPngName = `(?:${uuid}|[a-f0-9]{64})`;
const release = `versions/${uuid}/`;
const MiB = 1024 * 1024;
function freeze(value) {
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}
const rule = (id, kind, path, pattern, mediaType, classification, origin, required2, maxBytes = MiB) => ({ id, kind, path, pattern, mediaType, classification, origin, required: required2, maxBytes, imageApproval: kind === "image" });
const agentDataPolicy = freeze({
  schemaVersion: 1,
  policyVersion: 1,
  id: "case-redactor-agent-data-v1",
  defaultDecision: "deny",
  rootName: "02_Agent脱敏材料",
  access: "read-only",
  versionSelection: "current-pointer-only",
  maxArtifacts: 1024,
  maxTotalBytes: 256 * MiB,
  forbiddenData: ["original-documents", "raw-ocr", "reversible-mapping", "internal-configuration", "database", "cache", "logs", "keys", "credentials"],
  requiredChecks: { review: "approved", sensitiveScan: "passed", metadataScan: "passed", linkScan: "passed", linkType: "none" },
  trust: "Main supplies verified declarations; declarations alone do not scan or sanitize bytes.",
  network: "no-automatic-network-or-remote-mcp",
  rules: [
    rule("instructions", "instructions", "AGENTS.md", "^AGENTS\\.md$", "text/markdown", "public-control", "main-generated", true),
    rule("pointer", "pointer", "current.json", "^current\\.json$", "application/json", "public-control", "main-generated", true),
    rule("manifest", "manifest", "versions/<release-id>/manifest.json", `^${release}manifest\\.json$`, "application/json", "public-control", "main-generated", true),
    rule("safety-report", "safety-report", "versions/<release-id>/safety-report.json", `^${release}safety-report\\.json$`, "application/json", "public-control", "main-generated", true),
    rule("index", "index", "versions/<release-id>/案件材料索引.md", `^${release}案件材料索引\\.md$`, "text/markdown", "deidentified", "main-generated", true),
    rule("document", "document", "versions/<release-id>/documents/<artifact-id>.md", `^${release}documents/${uuid}\\.md$`, "text/markdown", "deidentified", "redaction-pipeline", false),
    rule("table", "table", "versions/<release-id>/tables/<artifact-id>.json", `^${release}tables/${uuid}\\.json$`, "application/json", "deidentified", "redaction-pipeline", false),
    rule("png", "image", "versions/<release-id>/assets/<artifact-id>.png", `^${release}assets/${publishedPngName}\\.png$`, "image/png", "deidentified", "redaction-pipeline", false, 8 * MiB),
    rule("jpeg", "image", "versions/<release-id>/assets/<artifact-id>.jpg", `^${release}assets/${uuid}\\.jpg$`, "image/jpeg", "deidentified", "redaction-pipeline", false, 8 * MiB)
  ]
});
const sha256Schema = string().length(64).regex(/^[a-f0-9]{64}$/);
const releaseIdSchema = string().length(36).regex(new RegExp(`^${uuid}$`));
union([
  strictObject({ schemaVersion: literal(1), releaseId: _null(), manifestSha256: _null() }),
  strictObject({ schemaVersion: literal(1), releaseId: releaseIdSchema, manifestSha256: sha256Schema })
]);
const variants = agentDataPolicy.rules.map((item) => strictObject({
  relativePath: string().min(1).max(256).regex(new RegExp(item.pattern)),
  kind: literal(item.kind),
  mediaType: literal(item.mediaType),
  classification: literal(item.classification),
  origin: literal(item.origin),
  review: literal("approved"),
  sensitiveScan: literal("passed"),
  metadataScan: literal("passed"),
  linkScan: literal("passed"),
  linkType: literal("none"),
  bytes: number().int().positive().max(item.maxBytes),
  sha256: sha256Schema,
  ...item.imageApproval ? { imageApproval: literal("approved") } : {}
}));
const agentArtifactSchema = union(variants);
strictObject({
  schemaVersion: literal(1),
  policyVersion: literal(1),
  releaseId: releaseIdSchema,
  artifacts: array(agentArtifactSchema).min(6).max(agentDataPolicy.maxArtifacts)
});
function classifyAgentPath(path) {
  if (typeof path !== "string" || path.length > 256 || path.normalize("NFC") !== path) return null;
  return agentDataPolicy.rules.find((item) => new RegExp(item.pattern).exec(path)?.[0] === path) ?? null;
}
const RELEASE_ALLOWLIST_VERSION = "release-allowlist-v1";
const RELEASE_STOP_CODES = [
  "SENSITIVE_RELEASE_PLAN_INVALID",
  "SENSITIVE_RELEASE_SOURCE_INVALID",
  "SENSITIVE_RELEASE_TARGET_INVALID",
  "SENSITIVE_RELEASE_TARGET_NOT_EMPTY",
  "SENSITIVE_RELEASE_PLAN_STALE",
  "SENSITIVE_RELEASE_SOURCE_IS_A_LINK",
  "SENSITIVE_RELEASE_SOURCE_IS_A_HARDLINK",
  "SENSITIVE_RELEASE_ENTRY_TOO_LARGE",
  "SENSITIVE_RELEASE_TOO_MANY_ENTRIES"
];
const RELEASE_EXCLUSION_CODES = [
  "SENSITIVE_RELEASE_NAME_IS_PRIVATE",
  "SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED",
  "SENSITIVE_RELEASE_MISPLACED_MATERIAL",
  "SENSITIVE_RELEASE_DIRECTORY_NOT_ALLOWED",
  "SENSITIVE_RELEASE_ENTRY_NOT_A_FILE"
];
const RELEASE_GUARD_CODES = [
  "SENSITIVE_RELEASE_COPY_CHANGED",
  "SENSITIVE_RELEASE_RECORD_DRIFT"
];
const RELEASE_REFUSAL_CODES = [...RELEASE_STOP_CODES, ...RELEASE_EXCLUSION_CODES];
const RELEASE_CODES = [...RELEASE_REFUSAL_CODES, ...RELEASE_GUARD_CODES];
const MESSAGES$1 = {
  SENSITIVE_RELEASE_PLAN_INVALID: "请求不是本层认识的一次构建",
  SENSITIVE_RELEASE_SOURCE_INVALID: "源目录不存在或不是目录",
  SENSITIVE_RELEASE_TARGET_INVALID: "目标目录与源目录重了，或落在源目录里面",
  SENSITIVE_RELEASE_TARGET_NOT_EMPTY: "目标目录里已经有东西，重建既不合并也不清空",
  SENSITIVE_RELEASE_PLAN_STALE: "计划算出来之后源变了，这次构建对着的不是那个计划",
  SENSITIVE_RELEASE_SOURCE_IS_A_LINK: "这个路径不是字节所在的地方",
  SENSITIVE_RELEASE_SOURCE_IS_A_HARDLINK: "这份字节还有别的名字，而本层看不到是哪一个",
  SENSITIVE_RELEASE_ENTRY_TOO_LARGE: "单份文件超过字节上限",
  SENSITIVE_RELEASE_TOO_MANY_ENTRIES: "条目数超过上限",
  SENSITIVE_RELEASE_NAME_IS_PRIVATE: "这个名字本身是私密记号",
  SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED: "这个扩展名不在允许列表里",
  SENSITIVE_RELEASE_MISPLACED_MATERIAL: "扩展名允许，但不允许放在这个目录",
  SENSITIVE_RELEASE_DIRECTORY_NOT_ALLOWED: "源目录第一层出现了布局之外的目录",
  SENSITIVE_RELEASE_ENTRY_NOT_A_FILE: "材料目录里出现了一个目录",
  SENSITIVE_RELEASE_COPY_CHANGED: "写出去的字节与读到的字节不同",
  SENSITIVE_RELEASE_RECORD_DRIFT: "记录说的与它自己回读出来的不一致"
};
const RELEASE_LAYOUT = [
  { directory: "documents", extensions: [".md"] },
  { directory: "tables", extensions: [".json"] },
  { directory: "assets", extensions: [".png"] }
];
const RELEASE_MAX_FILE_BYTES = 1048576;
function foldAscii(text) {
  return text.replace(/[A-Z]/g, (character) => String.fromCharCode(character.charCodeAt(0) + 32));
}
function foldReleaseName(name) {
  return foldAscii(name.normalize("NFKC"));
}
function releaseExtensionOf(name) {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return `.${foldReleaseName(name.slice(dot + 1))}`;
}
function releasePlacement(directory) {
  const folded = foldReleaseName(directory);
  for (const entry of RELEASE_LAYOUT) {
    if (foldReleaseName(entry.directory) === folded) return entry.extensions;
  }
  return null;
}
const SHA256_HEX$1 = string().regex(/^[0-9a-f]{64}$/);
const releasePath$2 = string().superRefine((value, context) => {
  const segments = value.split("/");
  if (segments.length !== 2) {
    context.addIssue({ code: "custom", message: `${value} is not exactly two segments` });
    return;
  }
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") {
      context.addIssue({ code: "custom", message: `${value} has an empty or dotted segment` });
    }
    if (segment !== segment.trim()) {
      context.addIssue({ code: "custom", message: `${value} has a padded segment` });
    }
  }
  if (releasePlacement(segments[0]) === null) {
    context.addIssue({ code: "custom", message: `${value} is not in the layout` });
  }
});
const RELEASE_ENTRY_KINDS = ["document", "table", "asset"];
const copySchema = strictObject({
  path: releasePath$2,
  kind: _enum(RELEASE_ENTRY_KINDS),
  byteSize: int().nonnegative().max(RELEASE_MAX_FILE_BYTES),
  digest: SHA256_HEX$1
});
const refusedSchema = strictObject({
  path: string().min(1),
  // A plan can only ever carry an exclusion: a stop stops the build, so it never
  // reaches a plan - and a plan that named a stop would be describing a build
  // that cannot happen, with a reason a caller would go looking for in their own
  // directory.
  code: _enum(RELEASE_EXCLUSION_CODES)
});
const countsSchema = strictObject({
  copyCount: int().nonnegative(),
  documentCount: int().nonnegative(),
  tableCount: int().nonnegative(),
  assetCount: int().nonnegative(),
  refusedCount: int().nonnegative(),
  byteCount: int().nonnegative()
});
const ordered = (paths) => {
  const sorted = [...paths].sort((left, right) => Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8")));
  return paths.every((path, index) => path === sorted[index]);
};
strictObject({
  schemaVersion: literal(1),
  allowlistVersion: literal(RELEASE_ALLOWLIST_VERSION),
  planDigest: SHA256_HEX$1,
  copies: array(copySchema),
  refused: array(refusedSchema),
  counts: countsSchema
}).superRefine((plan, context) => {
  const paths = plan.copies.map((entry) => entry.path);
  if (new Set(paths).size !== paths.length) {
    context.addIssue({ code: "custom", message: "a path is named twice" });
  }
  if (!ordered(paths)) {
    context.addIssue({ code: "custom", message: "copies are not in the bytes-of-the-path order" });
  }
  const refusedPaths = plan.refused.map((entry) => entry.path);
  if (new Set(refusedPaths.map((path, index) => `${path}:${plan.refused[index].code}`)).size !== refusedPaths.length) {
    context.addIssue({ code: "custom", message: "a refusal is recorded twice" });
  }
  const counts = plan.counts;
  if (counts.copyCount !== plan.copies.length || counts.refusedCount !== plan.refused.length || counts.documentCount !== plan.copies.filter((entry) => entry.kind === "document").length || counts.tableCount !== plan.copies.filter((entry) => entry.kind === "table").length || counts.assetCount !== plan.copies.filter((entry) => entry.kind === "asset").length || counts.byteCount !== plan.copies.reduce((total, entry) => total + entry.byteSize, 0)) {
    context.addIssue({ code: "custom", message: "the counts are not what they count" });
  }
  for (const entry of plan.copies) {
    const extension = releaseExtensionOf(entry.path.split("/")[1]);
    const placement = releasePlacement(entry.path.split("/")[0]);
    if (placement === null || !placement.includes(extension)) {
      context.addIssue({ code: "custom", message: `${entry.path} would not cross this layout` });
    }
  }
});
strictObject({
  schemaVersion: literal(1),
  allowlistVersion: literal(RELEASE_ALLOWLIST_VERSION),
  planDigest: SHA256_HEX$1,
  copied: array(copySchema),
  refused: array(refusedSchema),
  counts: countsSchema,
  targetEntryCount: int().nonnegative(),
  targetDigest: SHA256_HEX$1
}).superRefine((record2, context) => {
  if (record2.targetEntryCount !== record2.copied.length) {
    context.addIssue({ code: "custom", message: "the target count is not the copies" });
  }
  if (record2.counts.copyCount !== record2.copied.length) {
    context.addIssue({ code: "custom", message: "the counts are not what they count" });
  }
});
const releaseAllowlistContract = {
  layout: RELEASE_LAYOUT.map((entry) => ({
    directory: entry.directory,
    extensions: [...entry.extensions]
  })),
  exclusionCodes: [...RELEASE_EXCLUSION_CODES],
  codes: [...RELEASE_CODES],
  messages: Object.fromEntries(RELEASE_CODES.map((code) => [code, MESSAGES$1[code]]))
};
const ATOMIC_RELEASE_VERSION = "atomic-release-v1";
const PUBLISH_STAGE_ROOT_INVALID = "SENSITIVE_PUBLISH_ROOT_INVALID";
const PUBLISH_STAGE_RELEASE_ID_INVALID = "SENSITIVE_PUBLISH_RELEASE_ID_INVALID";
const PUBLISH_STAGE_STAGING_INVALID = "SENSITIVE_PUBLISH_STAGING_INVALID";
const PUBLISH_STAGE_CANDIDATE_INVALID = "SENSITIVE_PUBLISH_CANDIDATE_INVALID";
const PUBLISH_STAGE_ENTRY_TOO_LARGE = "SENSITIVE_PUBLISH_ENTRY_TOO_LARGE";
const PUBLISH_STAGE_TOO_MANY_ENTRIES = "SENSITIVE_PUBLISH_TOO_MANY_ENTRIES";
const PUBLISH_STAGE_LEDGER_INVALID = "SENSITIVE_PUBLISH_LEDGER_INVALID";
const PUBLISH_COMMIT_VERSION_EXISTS = "SENSITIVE_PUBLISH_VERSION_EXISTS";
const PUBLISH_SWITCH_POINTER_INVALID = "SENSITIVE_PUBLISH_POINTER_INVALID";
const PUBLISH_SWITCH_ALREADY_CURRENT = "SENSITIVE_PUBLISH_ALREADY_CURRENT";
const PUBLISH_RECOVER_JOURNAL_INVALID = "SENSITIVE_PUBLISH_JOURNAL_INVALID";
const PUBLISH_RECOVER_POINTER_DANGLING = "SENSITIVE_PUBLISH_POINTER_DANGLING";
const PUBLISH_RECOVER_NO_VERSION = "SENSITIVE_PUBLISH_NO_VERSION";
const PUBLISH_GUARD_CANDIDATE_DRIFT = "SENSITIVE_PUBLISH_CANDIDATE_DRIFT";
const PUBLISH_GUARD_POINTER_DRIFT = "SENSITIVE_PUBLISH_POINTER_DRIFT";
const PUBLISH_STOP_CODES = [
  PUBLISH_STAGE_ROOT_INVALID,
  PUBLISH_STAGE_RELEASE_ID_INVALID,
  PUBLISH_STAGE_STAGING_INVALID,
  PUBLISH_STAGE_CANDIDATE_INVALID,
  PUBLISH_STAGE_ENTRY_TOO_LARGE,
  PUBLISH_STAGE_TOO_MANY_ENTRIES,
  PUBLISH_STAGE_LEDGER_INVALID,
  PUBLISH_COMMIT_VERSION_EXISTS,
  PUBLISH_SWITCH_POINTER_INVALID,
  PUBLISH_SWITCH_ALREADY_CURRENT,
  PUBLISH_RECOVER_JOURNAL_INVALID,
  PUBLISH_RECOVER_POINTER_DANGLING,
  PUBLISH_RECOVER_NO_VERSION
];
const PUBLISH_GUARD_CODES = [
  PUBLISH_GUARD_CANDIDATE_DRIFT,
  PUBLISH_GUARD_POINTER_DRIFT
];
const PUBLISH_CODES = [...PUBLISH_STOP_CODES, ...PUBLISH_GUARD_CODES];
const MESSAGES = {
  SENSITIVE_PUBLISH_ROOT_INVALID: "发布区不是一个本层能按路径写进去的地方",
  SENSITIVE_PUBLISH_RELEASE_ID_INVALID: "版本号不是本层认识的一个名字",
  SENSITIVE_PUBLISH_STAGING_INVALID: "暂存区与版本目录不在同一个卷上，或建不出来",
  SENSITIVE_PUBLISH_CANDIDATE_INVALID: "候选不是一份本层能交出去的版本",
  SENSITIVE_PUBLISH_ENTRY_TOO_LARGE: "单份文件超过字节上限",
  SENSITIVE_PUBLISH_TOO_MANY_ENTRIES: "条目数超过上限",
  SENSITIVE_PUBLISH_VERSION_EXISTS: "这个版本号已经发布过了，本层不覆盖它",
  SENSITIVE_PUBLISH_POINTER_INVALID: "当前的指针不是本层认识的文档",
  SENSITIVE_PUBLISH_ALREADY_CURRENT: "这个版本就是当前版本，没有可切换的东西",
  SENSITIVE_PUBLISH_JOURNAL_INVALID: "恢复日志不是本层认识的文档",
  SENSITIVE_PUBLISH_POINTER_DANGLING: "指针指向的东西不是本层能背书的版本",
  SENSITIVE_PUBLISH_NO_VERSION: "没有可以回退到的版本",
  SENSITIVE_PUBLISH_LEDGER_INVALID: "发布台账不是本层认识的文档",
  SENSITIVE_PUBLISH_CANDIDATE_DRIFT: "校验过的候选与正在提交的候选不是同一棵树",
  SENSITIVE_PUBLISH_POINTER_DRIFT: "写出去的指针与读回来的指针不是同一份"
};
const PUBLISH_ROOT_FILES = ["案件材料索引.md", "safety-report.json"];
const PUBLISH_MANIFEST_NAME = "manifest.json";
const PUBLISH_STAGING_PREFIX = ".CaseRedactor.publish-staging-";
const PUBLISH_LAYOUT = [
  { directory: "documents", extensions: [".md"] },
  { directory: "tables", extensions: [".json"] },
  { directory: "assets", extensions: [".png"] }
];
const PUBLISH_CHECKPOINTS = [
  "staging-created",
  "candidate-filled",
  "candidate-prepared",
  "version-committed",
  "pointer-written",
  "pointer-switched",
  "instructions-written",
  "done"
];
const PUBLISH_POINTER_UNPUBLISHED = Object.freeze({
  schemaVersion: 1,
  releaseId: null,
  manifestSha256: null
});
const PUBLISH_JOURNAL_STATES = ["idle", "staging", "committed"];
const PUBLISH_LEDGER_KINDS = ["published", "rolled-back"];
const PUBLISH_MAX_ENTRIES = 512;
const PUBLISH_MAX_FILE_BYTES = 1048576;
const PUBLISH_RELEASE_ID_MAX_LENGTH = 64;
function publishExtensionOf(name) {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return `.${foldReleaseName(name.slice(dot + 1))}`;
}
function publishPlacement(directory) {
  const folded = foldReleaseName(directory);
  for (const entry of PUBLISH_LAYOUT) {
    if (foldReleaseName(entry.directory) === folded) return entry.extensions;
  }
  return null;
}
function publishReleaseIdRefusal(releaseId2) {
  if (releaseId2 === "" || releaseId2.length > PUBLISH_RELEASE_ID_MAX_LENGTH) {
    return PUBLISH_STAGE_RELEASE_ID_INVALID;
  }
  if (releaseId2.startsWith(".") || !/^[0-9A-Za-z._-]+$/.test(releaseId2)) {
    return PUBLISH_STAGE_RELEASE_ID_INVALID;
  }
  const stem = releaseId2.split(".")[0].toUpperCase();
  if (["CON", "PRN", "AUX", "NUL"].includes(stem) || (/^COM[1-9]$/.test(stem) || /^LPT[1-9]$/.test(stem))) {
    return PUBLISH_STAGE_RELEASE_ID_INVALID;
  }
  return null;
}
const SHA256_HEX = string().regex(/^[0-9a-f]{64}$/);
const releaseId = string().min(1).max(PUBLISH_RELEASE_ID_MAX_LENGTH);
const entryPath = string().superRefine((value, context) => {
  const segments = value.split("/");
  if (segments.length === 2) {
    for (const segment of segments) {
      if (segment === "" || segment === "." || segment === ".." || segment !== segment.trim()) {
        context.addIssue({ code: "custom", message: `${value} has a segment that is not a name` });
      }
    }
    if (publishPlacement(segments[0]) === null) {
      context.addIssue({ code: "custom", message: `${value} is not in the layout` });
    }
    const extensions = publishPlacement(segments[0]) ?? [];
    if (!extensions.includes(publishExtensionOf(segments[1]))) {
      context.addIssue({ code: "custom", message: `${value} would not cross this layout` });
    }
    return;
  }
  if (segments.length !== 1 || !PUBLISH_ROOT_FILES.includes(value)) {
    context.addIssue({ code: "custom", message: `${value} is not an entry of a version` });
  }
});
const orderedByBytes = (paths) => {
  const sorted = [...paths].sort((left, right) => Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8")));
  return paths.every((path, index) => path === sorted[index]);
};
strictObject({
  schemaVersion: literal(1),
  releaseVersion: literal(ATOMIC_RELEASE_VERSION),
  state: _enum(PUBLISH_JOURNAL_STATES),
  releaseId: releaseId.nullable(),
  staging: string().nullable()
}).superRefine((journal, context) => {
  if (journal.state === "idle" && (journal.releaseId !== null || journal.staging !== null)) {
    context.addIssue({ code: "custom", message: "an idle journal names something" });
  }
  if (journal.state === "staging" && (journal.releaseId !== null || !journal.staging?.startsWith(PUBLISH_STAGING_PREFIX))) {
    context.addIssue({ code: "custom", message: "a staging journal has no staging name" });
  }
  if (journal.state === "committed" && (journal.releaseId === null || journal.staging !== null)) {
    context.addIssue({ code: "custom", message: "a committed journal names no release" });
  }
});
strictObject({
  schemaVersion: literal(1),
  releaseVersion: literal(ATOMIC_RELEASE_VERSION),
  releaseId,
  entries: array(strictObject({
    path: entryPath,
    byteSize: int().nonnegative().max(PUBLISH_MAX_FILE_BYTES),
    digest: SHA256_HEX
  })),
  counts: strictObject({
    entryCount: int().nonnegative(),
    byteCount: int().nonnegative()
  }),
  contentDigest: SHA256_HEX,
  provenance: strictObject({
    sourcePlanDigest: SHA256_HEX.nullable(),
    indexDigest: SHA256_HEX.nullable(),
    reportDigest: SHA256_HEX.nullable()
  })
}).superRefine((manifest, context) => {
  const paths = manifest.entries.map((entry) => entry.path);
  if (new Set(paths).size !== paths.length) {
    context.addIssue({ code: "custom", message: "an entry is named twice" });
  }
  if (!orderedByBytes(paths)) {
    context.addIssue({ code: "custom", message: "the entries are not in the bytes-of-the-path order" });
  }
  if (paths.includes(PUBLISH_MANIFEST_NAME)) {
    context.addIssue({ code: "custom", message: "the manifest describes itself" });
  }
  const counts = manifest.counts;
  if (counts.entryCount !== manifest.entries.length || counts.byteCount !== manifest.entries.reduce((total, entry) => total + entry.byteSize, 0)) {
    context.addIssue({ code: "custom", message: "the counts are not what they count" });
  }
  const missing = PUBLISH_ROOT_FILES.filter((name) => !paths.includes(name));
  if (missing.length > 0) {
    context.addIssue({ code: "custom", message: `the version carries no ${missing.join(", ")}` });
  }
});
const releasePointerSchema = strictObject({
  schemaVersion: literal(1),
  releaseId,
  manifestSha256: SHA256_HEX
}).superRefine((pointer, context) => {
  if (publishReleaseIdRefusal(pointer.releaseId) !== null) {
    context.addIssue({ code: "custom", message: "the release number is not one this layer would create" });
  }
});
const releasePointerUnpublishedSchema = strictObject({
  schemaVersion: literal(PUBLISH_POINTER_UNPUBLISHED.schemaVersion),
  releaseId: _null(),
  manifestSha256: _null()
});
union([releasePointerUnpublishedSchema, releasePointerSchema]);
strictObject({
  schemaVersion: literal(1),
  releaseVersion: literal(ATOMIC_RELEASE_VERSION),
  entries: array(strictObject({
    kind: _enum(PUBLISH_LEDGER_KINDS),
    releaseId,
    previousReleaseId: releaseId.nullable(),
    manifestDigest: SHA256_HEX
  }))
}).superRefine((ledger, context) => {
  for (const entry of ledger.entries) {
    if (entry.previousReleaseId === entry.releaseId) {
      context.addIssue({ code: "custom", message: "the release is its own predecessor" });
    }
  }
});
const atomicReleaseContract = {
  layout: PUBLISH_LAYOUT.map((entry) => ({
    directory: entry.directory,
    extensions: [...entry.extensions]
  })),
  checkpoints: [...PUBLISH_CHECKPOINTS],
  pointerUnpublished: { ...PUBLISH_POINTER_UNPUBLISHED },
  journalStates: [...PUBLISH_JOURNAL_STATES],
  ledgerKinds: [...PUBLISH_LEDGER_KINDS],
  codes: [...PUBLISH_CODES],
  messages: Object.fromEntries(PUBLISH_CODES.map((code) => [code, MESSAGES[code]]))
};
const AGENT_INDEX_VERSION = "agent-index-v1";
const AGENT_INDEX_ENTRY_KINDS = ["document", "table", "asset"];
const AGENT_INDEX_EXCLUDED_CODES = [
  "SENSITIVE_AGENT_LINK_ESCAPES_RELEASE",
  "SENSITIVE_AGENT_DIRECTORY_ALREADY_WALKED",
  "SENSITIVE_AGENT_NAME_COLLISION"
];
const AGENT_INDEX_BOUNDARY_FILES = [
  { path: "案件材料索引.md", role: "index" }
];
const AGENT_INDEX_BOUNDARY_ROLES = ["index"];
const AGENT_INDEX_CODE_REQUEST_INVALID = "SENSITIVE_AGENT_REQUEST_INVALID";
const AGENT_INDEX_CODE_PATH_OUTSIDE_RELEASE = "SENSITIVE_AGENT_PATH_OUTSIDE_RELEASE";
const AGENT_INDEX_CODE_LINK_ESCAPES_RELEASE = "SENSITIVE_AGENT_LINK_ESCAPES_RELEASE";
const AGENT_INDEX_CODE_NOT_IN_INDEX = "SENSITIVE_AGENT_NOT_IN_INDEX";
const AGENT_INDEX_CODE_RELEASE_INVALID = "SENSITIVE_AGENT_RELEASE_INVALID";
const AGENT_INDEX_CODE_REPORT_INVALID = "SENSITIVE_AGENT_REPORT_INVALID";
const AGENT_INDEX_CODE_ENTRY_TOO_LARGE = "SENSITIVE_AGENT_ENTRY_TOO_LARGE";
const AGENT_INDEX_CODE_TOO_MANY_ENTRIES = "SENSITIVE_AGENT_TOO_MANY_ENTRIES";
const AGENT_INDEX_CODE_DOCUMENT_MISSING = "SENSITIVE_AGENT_DOCUMENT_MISSING";
const AGENT_INDEX_CODE_DOCUMENT_UNREPORTED = "SENSITIVE_AGENT_DOCUMENT_UNREPORTED";
const AGENT_INDEX_CODE_RELEASE_NOT_CLEANED = "SENSITIVE_AGENT_RELEASE_NOT_CLEANED";
const AGENT_INDEX_CODE_DIGEST_MISMATCH = "SENSITIVE_AGENT_DIGEST_MISMATCH";
const AGENT_INDEX_CODE_WALK_UNSTABLE = "SENSITIVE_AGENT_WALK_UNSTABLE";
const AGENT_INDEX_CODE_INSTRUCTION_DRIFT = "SENSITIVE_AGENT_INSTRUCTION_DRIFT";
const AGENT_INDEX_REQUEST_CODES = [
  AGENT_INDEX_CODE_REQUEST_INVALID,
  AGENT_INDEX_CODE_PATH_OUTSIDE_RELEASE,
  AGENT_INDEX_CODE_LINK_ESCAPES_RELEASE,
  AGENT_INDEX_CODE_NOT_IN_INDEX
];
const AGENT_INDEX_BUILD_CODES = [
  AGENT_INDEX_CODE_RELEASE_INVALID,
  AGENT_INDEX_CODE_REPORT_INVALID,
  AGENT_INDEX_CODE_ENTRY_TOO_LARGE,
  AGENT_INDEX_CODE_TOO_MANY_ENTRIES,
  AGENT_INDEX_CODE_DOCUMENT_MISSING,
  AGENT_INDEX_CODE_DOCUMENT_UNREPORTED,
  AGENT_INDEX_CODE_RELEASE_NOT_CLEANED,
  AGENT_INDEX_CODE_DIGEST_MISMATCH
];
const AGENT_INDEX_GUARD_CODES = [
  AGENT_INDEX_CODE_WALK_UNSTABLE,
  AGENT_INDEX_CODE_INSTRUCTION_DRIFT
];
const AGENT_INDEX_CODES = [
  ...AGENT_INDEX_REQUEST_CODES,
  ...AGENT_INDEX_BUILD_CODES,
  ...AGENT_INDEX_GUARD_CODES
];
const AGENT_INDEX_MESSAGES = Object.freeze({
  SENSITIVE_AGENT_REQUEST_INVALID: "请求不是一条本目录内的相对路径",
  SENSITIVE_AGENT_PATH_OUTSIDE_RELEASE: "按分段解析后落在本目录之外",
  SENSITIVE_AGENT_LINK_ESCAPES_RELEASE: "路径写在本目录里，落点在本目录外",
  SENSITIVE_AGENT_NOT_IN_INDEX: "在本目录内，但不在材料清单里",
  SENSITIVE_AGENT_RELEASE_INVALID: "根目录不存在或不是目录",
  SENSITIVE_AGENT_REPORT_INVALID: "报告不是本层认识的那一份",
  SENSITIVE_AGENT_ENTRY_TOO_LARGE: "单份文件超过字节上限",
  SENSITIVE_AGENT_TOO_MANY_ENTRIES: "条目数超过上限",
  SENSITIVE_AGENT_DOCUMENT_MISSING: "报告里有这份文书，盘上没有",
  SENSITIVE_AGENT_DOCUMENT_UNREPORTED: "盘上有这份文书，报告里没有",
  SENSITIVE_AGENT_RELEASE_NOT_CLEANED: "盘上这份文书的字节是原文，不是安全文本",
  SENSITIVE_AGENT_DIGEST_MISMATCH: "盘上这份文书的字节既不是安全文本也不是原文",
  SENSITIVE_AGENT_WALK_UNSTABLE: "走盘给出的条目落不进本层自己的清单",
  SENSITIVE_AGENT_INSTRUCTION_DRIFT: "说明里的事实与清单自身算出的不一致"
});
const AGENT_INDEX_DOCUMENTS_PREFIX = "documents/";
const AGENT_INDEX_DOCUMENT_SUFFIX = ".md";
const AGENT_INDEX_FACTS_OPEN = "--- facts ---";
const AGENT_INDEX_FACTS_CLOSE = "--- end facts ---";
const AGENT_INDEX_PATH_ORDER = "utf8-bytes";
const AGENT_INDEX_PATH_CASE = process.platform === "win32" ? "insensitive" : "sensitive";
const AGENT_INDEX_DIGEST_RULE = "sha256-over-bytes-as-they-are-on-disk";
const AGENT_INDEX_MAX_ENTRIES = 512;
const AGENT_INDEX_MAX_FILE_BYTES = 1048576;
strictObject({
  request: string().max(1024),
  outcome: _enum(["ok", ...AGENT_INDEX_CODES]),
  path: string().max(240).optional()
}).superRefine((answer, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (answer.outcome === "ok" && answer.path === void 0)
    invalid("An accepted request names the path it resolves to");
  if (answer.outcome !== "ok" && answer.path !== void 0)
    invalid("A refusal resolves to nothing, and saying otherwise would name a file the reader may not open");
  if (answer.outcome !== "ok" && !AGENT_INDEX_REQUEST_CODES.includes(answer.outcome))
    invalid("A request is refused with a reason a request can meet, not with a fault of the release it names");
});
const shas$2 = string().regex(/^[0-9a-f]{64}$/);
const releasePath$1 = string().min(1).max(240).superRefine((value, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (value.startsWith("/") || value.includes("\\"))
    invalid("A path in the index is release-relative and uses forward slashes");
  if (value.split("/").some((segment) => segment === "" || segment === "." || segment === ".."))
    invalid("Every segment of a path in the index is a plain name");
  if (value.split("/").some((segment) => segment !== segment.replace(/^[ \t]+|[ \t]+$/g, "") || segment.endsWith(".")))
    invalid("No segment is padded or ends in a dot");
});
const entryShape$1 = {
  path: releasePath$1,
  kind: _enum(AGENT_INDEX_ENTRY_KINDS),
  byteSize: number().int().min(0).max(AGENT_INDEX_MAX_FILE_BYTES),
  digest: shas$2
};
const AGENT_INDEX_ENTRY_KEYS = Object.keys(entryShape$1);
const agentIndexEntrySchema = strictObject(entryShape$1);
const excludedShape = { path: releasePath$1, code: _enum(AGENT_INDEX_EXCLUDED_CODES) };
const AGENT_INDEX_EXCLUDED_KEYS = Object.keys(excludedShape);
const agentIndexExcludedSchema = strictObject(excludedShape);
const boundaryShape = {
  path: _enum(AGENT_INDEX_BOUNDARY_FILES.map((item) => item.path)),
  role: _enum(AGENT_INDEX_BOUNDARY_ROLES)
};
const AGENT_INDEX_BOUNDARY_KEYS = Object.keys(boundaryShape);
const agentIndexBoundarySchema = strictObject(boundaryShape);
const aliasShape = {
  digest: shas$2,
  paths: array(releasePath$1).min(2).max(AGENT_INDEX_MAX_ENTRIES)
};
const AGENT_INDEX_ALIAS_KEYS = Object.keys(aliasShape);
const agentIndexAliasSchema = strictObject(aliasShape);
const instructionsShape = {
  path: literal(AGENT_INDEX_BOUNDARY_FILES[0].path),
  digest: shas$2
};
const AGENT_INDEX_INSTRUCTIONS_KEYS = Object.keys(instructionsShape);
const agentIndexInstructionsSchema = strictObject(instructionsShape);
const countsShape = {
  entryCount: number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  documentCount: number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  tableCount: number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  assetCount: number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  excludedCount: number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  byteCount: number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES * AGENT_INDEX_MAX_FILE_BYTES),
  distinctDigestCount: number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  aliasGroupCount: number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  longestPathLength: number().int().min(0).max(240)
};
const AGENT_INDEX_COUNT_KEYS = Object.keys(countsShape);
const agentIndexCountsSchema = strictObject(countsShape);
const indexShape = {
  schemaVersion: literal(1),
  indexVersion: literal(AGENT_INDEX_VERSION),
  releaseId: string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
  entries: array(agentIndexEntrySchema).max(AGENT_INDEX_MAX_ENTRIES),
  excluded: array(agentIndexExcludedSchema).max(AGENT_INDEX_MAX_ENTRIES),
  boundaryDocuments: array(agentIndexBoundarySchema).length(AGENT_INDEX_BOUNDARY_FILES.length),
  aliasGroups: array(agentIndexAliasSchema).max(AGENT_INDEX_MAX_ENTRIES),
  counts: agentIndexCountsSchema,
  sourceReportDigest: shas$2,
  instructions: agentIndexInstructionsSchema,
  indexDigest: shas$2
};
const AGENT_INDEX_INDEX_KEYS = Object.keys(indexShape);
strictObject(indexShape).superRefine((index, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const paths = index.entries.map((entry) => entry.path);
  const byteOrdered = [...paths].sort(compareUtf8$1);
  if (paths.some((path, position) => path !== byteOrdered[position]))
    invalid("The entries are written in the order of their paths’ bytes, which both languages can keep");
  if (new Set(paths).size !== paths.length)
    invalid("A path names one material");
  const excludedPaths = index.excluded.map((item) => item.path);
  const excludedOrdered = [...excludedPaths].sort(compareUtf8$1);
  if (excludedPaths.some((path, position) => path !== excludedOrdered[position]))
    invalid("The exclusions are written in the order of their paths’ bytes");
  if (excludedPaths.some((path) => paths.includes(path)))
    invalid("A path is either a material or an exclusion, not both");
  const boundaryPaths = index.boundaryDocuments.map((document) => document.path);
  if (JSON.stringify(boundaryPaths) !== JSON.stringify(AGENT_INDEX_BOUNDARY_FILES.map((item) => item.path)))
    invalid("The boundary document is the one fixed name, and it is never a material");
  if (index.boundaryDocuments.some((document) => paths.includes(document.path)))
    invalid("A boundary document is not listed as a material");
  const counts = index.counts;
  if (counts.entryCount !== index.entries.length)
    invalid("The entry count is the entries counted");
  if (counts.documentCount !== index.entries.filter((entry) => entry.kind === "document").length)
    invalid("The document count is the documents counted");
  if (counts.tableCount !== index.entries.filter((entry) => entry.kind === "table").length)
    invalid("The table count is the tables counted");
  if (counts.assetCount !== index.entries.filter((entry) => entry.kind === "asset").length)
    invalid("The asset count is the assets counted");
  if (counts.documentCount + counts.tableCount + counts.assetCount !== counts.entryCount)
    invalid("Every material is a document, a table or an asset");
  if (counts.excludedCount !== index.excluded.length)
    invalid("The exclusion count is the exclusions counted");
  if (counts.byteCount !== index.entries.reduce((total, entry) => total + entry.byteSize, 0))
    invalid("The byte count is the sizes added up");
  if (counts.distinctDigestCount !== new Set(index.entries.map((entry) => entry.digest)).size)
    invalid("The distinct digest count is the digests counted");
  if (counts.longestPathLength !== Math.max(0, ...paths.map((path) => path.length)))
    invalid("The longest path length is the longest path");
  const groups = /* @__PURE__ */ new Map();
  for (const entry of index.entries)
    groups.set(entry.digest, [...groups.get(entry.digest) ?? [], entry.path]);
  const wantedAliases = [...groups.entries()].filter(([, named]) => named.length > 1).map(([digest, named]) => ({ digest, paths: named })).sort((left, right) => compareUtf8$1(left.digest, right.digest));
  if (counts.aliasGroupCount !== wantedAliases.length)
    invalid("The alias count is the digests with more than one name");
  if (JSON.stringify(index.aliasGroups.map((group) => [group.digest, group.paths])) !== JSON.stringify(wantedAliases.map((group) => [group.digest, group.paths])))
    invalid("An alias group is one digest under several names, and every one of them is a material");
});
function compareUtf8$1(left, right) {
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  const shared = Math.min(leftBytes.length, rightBytes.length);
  for (let position = 0; position < shared; position += 1)
    if (leftBytes[position] !== rightBytes[position])
      return leftBytes[position] - rightBytes[position];
  return leftBytes.length - rightBytes.length;
}
({
  entryKinds: [...AGENT_INDEX_ENTRY_KINDS],
  excludedCodes: [...AGENT_INDEX_EXCLUDED_CODES],
  boundaryFiles: AGENT_INDEX_BOUNDARY_FILES.map((item) => ({ path: item.path, role: item.role })),
  boundaryRoles: [...AGENT_INDEX_BOUNDARY_ROLES],
  entryKeys: [...AGENT_INDEX_ENTRY_KEYS],
  excludedKeys: [...AGENT_INDEX_EXCLUDED_KEYS],
  boundaryKeys: [...AGENT_INDEX_BOUNDARY_KEYS],
  aliasKeys: [...AGENT_INDEX_ALIAS_KEYS],
  instructionsKeys: [...AGENT_INDEX_INSTRUCTIONS_KEYS],
  countKeys: [...AGENT_INDEX_COUNT_KEYS],
  indexKeys: [...AGENT_INDEX_INDEX_KEYS],
  codes: [...AGENT_INDEX_CODES],
  messages: Object.fromEntries([...AGENT_INDEX_CODES].map((code) => [code, AGENT_INDEX_MESSAGES[code]]))
});
object({
  schemaVersion: literal(1),
  indexVersion: literal(AGENT_INDEX_VERSION),
  entryKinds: array(_enum(AGENT_INDEX_ENTRY_KINDS)),
  excludedCodes: array(_enum(AGENT_INDEX_EXCLUDED_CODES)),
  boundaryFiles: array(agentIndexBoundarySchema),
  boundaryRoles: array(_enum(AGENT_INDEX_BOUNDARY_ROLES)),
  entryKeys: array(string()),
  excludedKeys: array(string()),
  boundaryKeys: array(string()),
  aliasKeys: array(string()),
  instructionsKeys: array(string()),
  countKeys: array(string()),
  indexKeys: array(string()),
  factValueKeys: array(string()),
  factListKeys: array(string()),
  factsOpen: literal(AGENT_INDEX_FACTS_OPEN),
  factsClose: literal(AGENT_INDEX_FACTS_CLOSE),
  requestCodes: array(string()),
  buildCodes: array(string()),
  guardCodes: array(string()),
  codes: array(string()),
  messages: record(string(), string()),
  documentsPrefix: literal(AGENT_INDEX_DOCUMENTS_PREFIX),
  documentSuffix: literal(AGENT_INDEX_DOCUMENT_SUFFIX),
  pathOrder: literal(AGENT_INDEX_PATH_ORDER),
  pathCase: literal(AGENT_INDEX_PATH_CASE),
  digestRule: literal(AGENT_INDEX_DIGEST_RULE),
  maxEntries: number().int().positive(),
  maxFileBytes: number().int().positive()
});
const SAFE_MARKDOWN_VERSION = "safe-markdown-v1";
const SAFE_MARKDOWN_FAMILIES = ["egress", "hidden", "uri", "resource"];
const SAFE_MARKDOWN_FAMILY_LABELS = Object.freeze({ egress: "外链", hidden: "隐藏数据", uri: "危险 URI", resource: "目录外资源引用" });
const SAFE_MARKDOWN_KINDS = [
  "external-link",
  "external-image",
  "bare-url",
  "html-comment",
  "invisible-character",
  "hidden-element",
  "dangerous-uri",
  "out-of-directory-reference"
];
const SAFE_MARKDOWN_KIND_FAMILY = Object.freeze({
  "external-link": "egress",
  "external-image": "egress",
  "bare-url": "egress",
  "html-comment": "hidden",
  "invisible-character": "hidden",
  "hidden-element": "hidden",
  "dangerous-uri": "uri",
  "out-of-directory-reference": "resource"
});
const SAFE_MARKDOWN_DISGUISES = ["entity", "invisible", "percent", "whitespace"];
const SAFE_MARKDOWN_INVISIBLE_RANGES = Object.freeze([
  [0, 8],
  [11, 13],
  [14, 31],
  [127, 127],
  [128, 159],
  [173, 173],
  [1564, 1564],
  [6158, 6158],
  [8203, 8207],
  [8234, 8238],
  [8288, 8303],
  [65279, 65279],
  [65529, 65531],
  [119155, 119162],
  [65024, 65039],
  [917504, 917631],
  [917760, 917999]
].map((range) => [range[0], range[1]]));
function isInvisibleCodepoint(codepoint) {
  return SAFE_MARKDOWN_INVISIBLE_RANGES.some(([start, end]) => codepoint >= start && codepoint <= end);
}
const SAFE_MARKDOWN_MAX_DOCUMENTS = 64;
const SAFE_MARKDOWN_MAX_TEXT_CHARACTERS = 1e6;
const SAFE_MARKDOWN_MAX_FINDINGS = 2e4;
const SAFE_MARKDOWN_MAX_ROUNDS = 8;
const SAFE_MARKDOWN_RELEASE_ID_PATTERN = "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$";
const SAFE_MARKDOWN_DOCUMENT_PATH_PATTERN = "^versions/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/documents/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.md$";
const SAFE_MARKDOWN_ELEMENT_NAME_PATTERN = "^[a-z][a-z0-9-]{0,31}$";
const SAFE_MARKDOWN_SCHEME_PATTERN = "^[a-z][a-z0-9+.-]{0,31}$";
const safeMarkdownMessages = Object.freeze({
  SENSITIVE_PUBLISH_INPUT_INVALID: "文档列表、文档编号或正文形状不合法",
  SENSITIVE_PUBLISH_RELEASE_INVALID: "releaseId 不是 v4 UUID",
  SENSITIVE_PUBLISH_DOCUMENT_DUPLICATE: "同一个 release 里出现了两个相同 documentId",
  SENSITIVE_PUBLISH_DOCUMENT_PATH_OUTSIDE_RELEASE: "文档路径不在该 release 的 documents/ 下",
  SENSITIVE_PUBLISH_TEXT_TOO_LONG: "正文长度超过上限",
  SENSITIVE_PUBLISH_TOO_MANY_DOCUMENTS: "文档数超过上限",
  SENSITIVE_PUBLISH_TOO_MANY_FINDINGS: "待清除项数超过上限",
  SENSITIVE_PUBLISH_NOT_CONVERGED: "在轮次上限内没有读到不再变化的文本",
  SENSITIVE_PUBLISH_REMOVALS_OVERLAP: "删除区间互相重叠，输出无从定义",
  SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED: "两遍删除算法给出的安全文本不一致"
});
const SAFE_MARKDOWN_GUARD_CODES = ["SENSITIVE_PUBLISH_REMOVALS_OVERLAP", "SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED"];
const safeMarkdownCodeSchema = _enum(
  Object.keys(safeMarkdownMessages)
);
const shas$1 = string().regex(/^[a-f0-9]{64}$/);
const offsetSchema = number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS);
const documentIdSchema = string().min(1).max(64);
const roundNumberSchema = number().int().min(1).max(SAFE_MARKDOWN_MAX_ROUNDS);
const familySchema = _enum(SAFE_MARKDOWN_FAMILIES);
const kindSchema = _enum(SAFE_MARKDOWN_KINDS);
const removalShape = { start: offsetSchema, end: offsetSchema };
const SAFE_MARKDOWN_REMOVAL_KEYS = Object.keys(removalShape);
const safeMarkdownRemovalSchema = strictObject(removalShape);
const findingShape$1 = {
  documentId: documentIdSchema,
  round: roundNumberSchema,
  kind: kindSchema,
  family: familySchema,
  start: offsetSchema,
  end: offsetSchema,
  length: number().int().min(1).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  removals: array(safeMarkdownRemovalSchema).min(1).max(16),
  codepoint: number().int().min(0).max(1114111).nullable(),
  scheme: string().max(32).regex(new RegExp(SAFE_MARKDOWN_SCHEME_PATTERN)).nullable(),
  disguises: array(_enum(SAFE_MARKDOWN_DISGUISES)).min(1).max(4).nullable(),
  element: string().max(32).regex(new RegExp(SAFE_MARKDOWN_ELEMENT_NAME_PATTERN)).nullable(),
  unterminated: boolean().nullable()
};
const SAFE_MARKDOWN_FINDING_KEYS = Object.keys(findingShape$1);
const safeMarkdownFindingSchema = strictObject(findingShape$1).superRefine((finding, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (finding.family !== SAFE_MARKDOWN_KIND_FAMILY[finding.kind])
    invalid("A finding belongs to its kind’s family, not to a family of its own choosing");
  if (finding.length !== finding.end - finding.start)
    invalid("A finding is as long as the span it names");
  let cursor = finding.start;
  for (const span of finding.removals) {
    if (span.start < cursor || span.end < span.start || span.end > finding.end)
      invalid("The removals are ordered, disjoint and inside the finding");
    cursor = span.end;
  }
  if (finding.removals.reduce((total, span) => total + (span.end - span.start), 0) > finding.length)
    invalid("A finding cannot delete more than it spans");
  if (finding.codepoint === null) {
    if (finding.kind === "invisible-character") invalid("A hidden character names its codepoint");
  } else {
    if (finding.kind !== "invisible-character")
      invalid("Only a hidden character carries a codepoint");
    if (!isInvisibleCodepoint(finding.codepoint))
      invalid("A codepoint outside this layer’s own table is not invisible here");
  }
  if (finding.scheme !== null && !["external-link", "external-image", "dangerous-uri"].includes(finding.kind)) invalid("A scheme belongs to a destination that was refused for it");
  if (finding.disguises !== null && !["external-link", "external-image", "dangerous-uri", "out-of-directory-reference"].includes(finding.kind)) invalid("A disguise belongs to a reference, not to a hidden character");
  if (finding.element !== null && ["invisible-character", "bare-url", "html-comment"].includes(finding.kind))
    invalid("An HTML element is not an invisible character, a bare URL or a comment");
  if (finding.unterminated === true && !["html-comment", "hidden-element"].includes(finding.kind))
    invalid("Only a construct that has a body can be unterminated");
});
const roundShape = {
  round: roundNumberSchema,
  inputLength: number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  outputLength: number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  findingCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  removedCharacterCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  keptReferenceCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  refusedReferenceCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  inputDigest: shas$1,
  outputDigest: shas$1
};
const SAFE_MARKDOWN_ROUND_KEYS = Object.keys(roundShape);
const safeMarkdownRoundSchema = strictObject(roundShape);
const documentStatsShape = {
  sourceCharacterCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  safeCharacterCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  removedCharacterCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  findingCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  kindCount: number().int().min(0).max(SAFE_MARKDOWN_KINDS.length),
  familyCount: number().int().min(0).max(SAFE_MARKDOWN_FAMILIES.length),
  rounds: number().int().min(1).max(SAFE_MARKDOWN_MAX_ROUNDS),
  converged: boolean(),
  keptReferenceCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  refusedReferenceCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  referenceCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS)
};
const SAFE_MARKDOWN_STATS_KEYS = Object.keys(documentStatsShape);
const safeMarkdownDocumentStatsSchema = strictObject(documentStatsShape);
const documentShape = {
  documentId: documentIdSchema,
  path: string().max(256).regex(new RegExp(SAFE_MARKDOWN_DOCUMENT_PATH_PATTERN)),
  sourceLength: number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  sourceDigest: shas$1,
  safeLength: number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS),
  safeDigest: shas$1,
  rounds: number().int().min(1).max(SAFE_MARKDOWN_MAX_ROUNDS),
  roundDetails: array(safeMarkdownRoundSchema).min(1).max(SAFE_MARKDOWN_MAX_ROUNDS),
  findings: array(safeMarkdownFindingSchema).max(SAFE_MARKDOWN_MAX_FINDINGS),
  stats: safeMarkdownDocumentStatsSchema,
  converged: boolean()
};
const SAFE_MARKDOWN_DOCUMENT_KEYS = Object.keys(documentShape);
const safeMarkdownDocumentSchema = strictObject(documentShape).superRefine((document, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (document.rounds !== document.roundDetails.length)
    invalid("A document states every pass it made, including the one that found nothing");
  document.roundDetails.forEach((detail, index) => {
    if (detail.round !== index + 1)
      invalid("The passes are numbered from one without gaps");
    const next = document.roundDetails[index + 1];
    if (next && detail.outputLength !== next.inputLength)
      invalid("A pass reads what the pass before it produced");
    if (next && detail.outputDigest !== next.inputDigest)
      invalid("A pass reads the text the pass before it wrote");
    const own2 = document.findings.filter((finding) => finding.round === detail.round);
    if (own2.length !== detail.findingCount)
      invalid("A pass found as many things as it lists");
    if (own2.reduce((total, finding) => total + finding.removals.reduce((sum, span) => sum + (span.end - span.start), 0), 0) !== detail.removedCharacterCount)
      invalid("What a pass deleted is the sum of what it says it deleted");
    if (detail.inputLength - detail.removedCharacterCount !== detail.outputLength)
      invalid("A pass deletes characters and adds none");
    for (const finding of own2) {
      if (finding.documentId !== document.documentId)
        invalid("A finding belongs to the document it is listed under");
      if (finding.end > detail.inputLength)
        invalid("A finding indexes the text of its own pass");
    }
    for (const finding of own2)
      if (finding.start > detail.inputLength)
        invalid("A finding starts inside the text of its own pass");
  });
  const last = document.roundDetails[document.roundDetails.length - 1];
  if (document.converged !== (last.findingCount === 0))
    invalid("The pass is a fixed point exactly when its last read found nothing more");
  if (!document.converged)
    invalid("A sanitised document must reach a fixed point, not stop early");
  const removed = document.findings.reduce((total, finding) => total + finding.removals.reduce((sum, span) => sum + (span.end - span.start), 0), 0);
  if (document.stats.removedCharacterCount !== removed)
    invalid("A document deleted as much as its findings say it did");
  if (document.sourceLength - document.stats.removedCharacterCount !== document.safeLength)
    invalid("The safe text is the source with the removals taken out");
  if (document.stats.sourceCharacterCount !== document.sourceLength || document.stats.safeCharacterCount !== document.safeLength)
    invalid("The statistics restate the lengths they are named after");
  if (document.stats.findingCount !== document.findings.length)
    invalid("A document found as many things as it lists");
  if (document.stats.rounds !== document.rounds || document.stats.converged !== document.converged)
    invalid("A document’s statistics restate its own passes");
  if (document.stats.kindCount !== new Set(document.findings.map((finding) => finding.kind)).size)
    invalid("The kinds a document saw are the kinds it lists");
  if (document.stats.familyCount !== new Set(document.findings.map((finding) => finding.family)).size)
    invalid("The families a document saw are the families it lists");
  if (document.stats.keptReferenceCount + document.stats.refusedReferenceCount !== document.stats.referenceCount)
    invalid("A reference was either kept or refused");
});
const byKindShape = {
  kind: kindSchema,
  family: familySchema,
  count: number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  removedCharacterCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS)
};
const SAFE_MARKDOWN_BY_KIND_KEYS = Object.keys(byKindShape);
const safeMarkdownByKindSchema = strictObject(byKindShape);
const byFamilyShape = {
  family: familySchema,
  label: string().min(2).max(12),
  count: number().int().min(0).max(SAFE_MARKDOWN_MAX_FINDINGS),
  removedCharacterCount: number().int().min(0).max(SAFE_MARKDOWN_MAX_TEXT_CHARACTERS)
};
const SAFE_MARKDOWN_BY_FAMILY_KEYS = Object.keys(byFamilyShape);
const safeMarkdownByFamilySchema = strictObject(byFamilyShape);
const reportStatsShape = {
  ...documentStatsShape,
  documentCount: number().int().min(1).max(SAFE_MARKDOWN_MAX_DOCUMENTS)
};
const SAFE_MARKDOWN_REPORT_STATS_KEYS = Object.keys(reportStatsShape);
const safeMarkdownReportStatsSchema = strictObject(reportStatsShape);
const reportShape = {
  schemaVersion: literal(1),
  publishVersion: literal(SAFE_MARKDOWN_VERSION),
  releaseId: string().regex(new RegExp(SAFE_MARKDOWN_RELEASE_ID_PATTERN)),
  documents: array(safeMarkdownDocumentSchema).min(1).max(SAFE_MARKDOWN_MAX_DOCUMENTS),
  findings: array(safeMarkdownFindingSchema).max(SAFE_MARKDOWN_MAX_FINDINGS),
  byKind: array(safeMarkdownByKindSchema).length(SAFE_MARKDOWN_KINDS.length),
  byFamily: array(safeMarkdownByFamilySchema).length(SAFE_MARKDOWN_FAMILIES.length),
  stats: safeMarkdownReportStatsSchema,
  reportDigest: shas$1
};
const SAFE_MARKDOWN_REPORT_KEYS = Object.keys(reportShape);
strictObject(reportShape).superRefine((report, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const ids = report.documents.map((document) => document.documentId);
  if (new Set(ids).size !== ids.length) invalid("One document may not be reported twice");
  for (const document of report.documents)
    if (!document.path.startsWith(`versions/${report.releaseId}/`))
      invalid("Every document is addressed inside this release");
  const listed = report.documents.flatMap((document) => document.findings);
  if (listed.length !== report.findings.length || listed.some((finding, index) => JSON.stringify(finding) !== JSON.stringify(report.findings[index])))
    invalid("The findings are exactly the findings of the documents, in order");
  report.byKind.forEach((entry, index) => {
    if (entry.kind !== SAFE_MARKDOWN_KINDS[index])
      invalid("The kinds are listed in the vocabulary’s own order");
    const own2 = report.findings.filter((finding) => finding.kind === entry.kind);
    if (own2.length !== entry.count) invalid("A per-kind count is the length of its own list");
    if (entry.family !== SAFE_MARKDOWN_KIND_FAMILY[entry.kind])
      invalid("A per-kind row carries the kind’s own family");
    if (own2.reduce((total, finding) => total + finding.removals.reduce((sum, span) => sum + (span.end - span.start), 0), 0) !== entry.removedCharacterCount)
      invalid("A per-kind tally is the sum of what it names");
  });
  report.byFamily.forEach((entry, index) => {
    if (entry.family !== SAFE_MARKDOWN_FAMILIES[index])
      invalid("The families are listed in the vocabulary’s own order");
    if (entry.label !== SAFE_MARKDOWN_FAMILY_LABELS[entry.family])
      invalid("A family carries this layer’s own label for it");
    const own2 = report.findings.filter((finding) => finding.family === entry.family);
    if (own2.length !== entry.count) invalid("A per-family count is the length of its own list");
    if (own2.reduce((total, finding) => total + finding.removals.reduce((sum, span) => sum + (span.end - span.start), 0), 0) !== entry.removedCharacterCount)
      invalid("A per-family tally is the sum of what it names");
  });
  const summed = (pick2) => report.documents.reduce((total, document) => total + pick2(document), 0);
  if (report.stats.documentCount !== report.documents.length)
    invalid("The report counts the documents it carries");
  if (report.stats.findingCount !== report.findings.length)
    invalid("The report counts the findings it carries");
  for (const key of [
    "sourceCharacterCount",
    "safeCharacterCount",
    "removedCharacterCount",
    "keptReferenceCount",
    "refusedReferenceCount",
    "referenceCount"
  ])
    if (report.stats[key] !== summed((document) => document.stats[key]))
      invalid("The report’s totals are the sums of its documents");
  if (report.stats.rounds !== Math.max(...report.documents.map((document) => document.rounds)))
    invalid("The report states the longest chain of passes any document needed");
  if (report.stats.converged !== report.documents.every((document) => document.converged))
    invalid("The report converged when every document did");
  if (report.stats.kindCount !== new Set(report.findings.map((finding) => finding.kind)).size)
    invalid("The kinds the report saw are the kinds it lists");
  if (report.stats.familyCount !== new Set(report.findings.map((finding) => finding.family)).size)
    invalid("The families the report saw are the families it lists");
  if (report.stats.findingCount !== report.byKind.reduce((total, entry) => total + entry.count, 0) || report.stats.findingCount !== report.byFamily.reduce((total, entry) => total + entry.count, 0))
    invalid("The two tallies and the finding list are the same number of findings");
  if (report.stats.sourceCharacterCount - report.stats.removedCharacterCount !== report.stats.safeCharacterCount)
    invalid("The safe text is the source with the removals taken out");
});
strictObject({
  schemaVersion: literal(1),
  publishVersion: literal(SAFE_MARKDOWN_VERSION),
  families: array(_enum(SAFE_MARKDOWN_FAMILIES)),
  familyLabels: array(string()),
  kinds: array(_enum(SAFE_MARKDOWN_KINDS)),
  kindFamily: record(_enum(SAFE_MARKDOWN_KINDS), _enum(SAFE_MARKDOWN_FAMILIES)),
  documentKeys: array(string()),
  roundKeys: array(string()),
  findingKeys: array(string()),
  removalKeys: array(string()),
  byKindKeys: array(string()),
  byFamilyKeys: array(string()),
  statsKeys: array(string()),
  reportStatsKeys: array(string()),
  reportKeys: array(string()),
  externalSchemes: array(string()),
  dangerousSchemes: array(string()),
  bareSchemes: array(string()),
  allowedExtensions: array(string()),
  disguises: array(string()),
  activeElements: array(string()),
  voidElements: array(string()),
  hidingAttributes: array(string()),
  destinationAttributes: array(string()),
  invisibleRanges: array(array(number().int()).length(2)),
  invisibleCodepointCount: number().int().min(0),
  releaseIdPattern: string(),
  documentPathPattern: string(),
  elementNamePattern: string(),
  schemePattern: string(),
  maxDocuments: number().int(),
  maxTextCharacters: number().int(),
  maxFindings: number().int(),
  maxRounds: number().int(),
  codes: array(string()),
  guardCodes: array(string())
}).superRefine((contract, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const same = (left, right) => left.length === right.length && left.every((value, index) => value === right[index]);
  const tuples = [
    [contract.removalKeys, SAFE_MARKDOWN_REMOVAL_KEYS],
    [contract.findingKeys, SAFE_MARKDOWN_FINDING_KEYS],
    [contract.roundKeys, SAFE_MARKDOWN_ROUND_KEYS],
    [contract.statsKeys, SAFE_MARKDOWN_STATS_KEYS],
    [contract.reportStatsKeys, SAFE_MARKDOWN_REPORT_STATS_KEYS],
    [contract.documentKeys, SAFE_MARKDOWN_DOCUMENT_KEYS],
    [contract.byKindKeys, SAFE_MARKDOWN_BY_KIND_KEYS],
    [contract.byFamilyKeys, SAFE_MARKDOWN_BY_FAMILY_KEYS],
    [contract.reportKeys, SAFE_MARKDOWN_REPORT_KEYS]
  ];
  if (!tuples.every(([pinned, declared]) => same(pinned, declared)))
    invalid("A key tuple in the pin is not the shape it describes");
  if (!same(contract.kinds, SAFE_MARKDOWN_KINDS) || !same(contract.families, SAFE_MARKDOWN_FAMILIES))
    invalid("The pin’s vocabulary is this layer’s vocabulary");
  if (!same(contract.familyLabels, SAFE_MARKDOWN_FAMILIES.map((family) => SAFE_MARKDOWN_FAMILY_LABELS[family])))
    invalid("The pin’s family labels are this layer’s own labels");
  if (contract.codes.length !== Object.keys(safeMarkdownMessages).length || !contract.codes.every((code) => code in safeMarkdownMessages))
    invalid("The pin’s refusal vocabulary is this layer’s refusal vocabulary");
  if (!contract.guardCodes.every((code) => contract.codes.includes(code)))
    invalid("A guard is a refusal code, told apart by name rather than by being outside the list");
  if (contract.guardCodes.length !== SAFE_MARKDOWN_GUARD_CODES.length)
    invalid("The pin states which codes are guards");
  if (contract.invisibleCodepointCount !== SAFE_MARKDOWN_INVISIBLE_RANGES.reduce((total, [start, end]) => total + (end - start + 1), 0))
    invalid("The pin’s invisible-character count is its own ranges, counted");
});
({
  families: [...SAFE_MARKDOWN_FAMILIES],
  familyLabels: SAFE_MARKDOWN_FAMILIES.map((family) => SAFE_MARKDOWN_FAMILY_LABELS[family]),
  kinds: [...SAFE_MARKDOWN_KINDS],
  kindFamily: SAFE_MARKDOWN_KINDS.reduce((table, kind) => {
    table[kind] = SAFE_MARKDOWN_KIND_FAMILY[kind];
    return table;
  }, {}),
  documentKeys: [...SAFE_MARKDOWN_DOCUMENT_KEYS],
  roundKeys: [...SAFE_MARKDOWN_ROUND_KEYS],
  findingKeys: [...SAFE_MARKDOWN_FINDING_KEYS],
  removalKeys: [...SAFE_MARKDOWN_REMOVAL_KEYS],
  byKindKeys: [...SAFE_MARKDOWN_BY_KIND_KEYS],
  byFamilyKeys: [...SAFE_MARKDOWN_BY_FAMILY_KEYS],
  statsKeys: [...SAFE_MARKDOWN_STATS_KEYS],
  reportStatsKeys: [...SAFE_MARKDOWN_REPORT_STATS_KEYS],
  reportKeys: [...SAFE_MARKDOWN_REPORT_KEYS],
  disguises: [...SAFE_MARKDOWN_DISGUISES],
  invisibleRanges: SAFE_MARKDOWN_INVISIBLE_RANGES.map((range) => [range[0], range[1]]),
  invisibleCodepointCount: SAFE_MARKDOWN_INVISIBLE_RANGES.reduce((total, [start, end]) => total + (end - start + 1), 0)
});
const AGENT_ACCESS_VERSION = "agent-access-v1";
const AGENT_ACCESS_ROLES = ["material", "index", "report"];
const AGENT_ACCESS_CODE_REQUEST_INVALID = "SENSITIVE_ACCESS_REQUEST_INVALID";
const AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT = "SENSITIVE_ACCESS_PATH_OUTSIDE_GRANT";
const AGENT_ACCESS_CODE_LINK_ESCAPES_GRANT = "SENSITIVE_ACCESS_LINK_ESCAPES_GRANT";
const AGENT_ACCESS_CODE_NOT_IN_RELEASE = "SENSITIVE_ACCESS_NOT_IN_RELEASE";
const AGENT_ACCESS_CODE_NOT_A_MATERIAL = "SENSITIVE_ACCESS_NOT_A_MATERIAL";
const AGENT_ACCESS_CODE_POINTER_ABSENT = "SENSITIVE_ACCESS_POINTER_ABSENT";
const AGENT_ACCESS_CODE_POINTER_INVALID = "SENSITIVE_ACCESS_POINTER_INVALID";
const AGENT_ACCESS_CODE_VERSION_MISSING = "SENSITIVE_ACCESS_VERSION_MISSING";
const AGENT_ACCESS_CODE_VERSION_UNSOUND = "SENSITIVE_ACCESS_VERSION_UNSOUND";
const AGENT_ACCESS_CODE_INDEX_INVALID = "SENSITIVE_ACCESS_INDEX_INVALID";
const AGENT_ACCESS_CODE_INDEX_DRIFT = "SENSITIVE_ACCESS_INDEX_DRIFT";
const AGENT_ACCESS_CODE_TEXT_TOO_LARGE = "SENSITIVE_ACCESS_TEXT_TOO_LARGE";
const AGENT_ACCESS_CODE_TOO_MANY_HITS = "SENSITIVE_ACCESS_TOO_MANY_HITS";
const AGENT_ACCESS_CODE_QUERY_INVALID = "SENSITIVE_ACCESS_QUERY_INVALID";
const AGENT_ACCESS_CODE_GRANT_INVALID = "SENSITIVE_ACCESS_GRANT_INVALID";
const AGENT_ACCESS_CODE_INTERNAL_ENTRY = "SENSITIVE_ACCESS_INTERNAL_ENTRY";
const AGENT_ACCESS_CODE_READ_UNSTABLE = "SENSITIVE_ACCESS_READ_UNSTABLE";
const AGENT_ACCESS_STAGE_CODES = Object.freeze({
  request: [
    AGENT_ACCESS_CODE_REQUEST_INVALID,
    AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT,
    AGENT_ACCESS_CODE_LINK_ESCAPES_GRANT,
    AGENT_ACCESS_CODE_INTERNAL_ENTRY,
    AGENT_ACCESS_CODE_QUERY_INVALID
  ],
  resolve: [
    AGENT_ACCESS_CODE_NOT_IN_RELEASE,
    AGENT_ACCESS_CODE_NOT_A_MATERIAL,
    AGENT_ACCESS_CODE_POINTER_ABSENT,
    AGENT_ACCESS_CODE_POINTER_INVALID,
    AGENT_ACCESS_CODE_VERSION_MISSING,
    AGENT_ACCESS_CODE_VERSION_UNSOUND,
    AGENT_ACCESS_CODE_INDEX_INVALID,
    AGENT_ACCESS_CODE_GRANT_INVALID,
    AGENT_ACCESS_CODE_TEXT_TOO_LARGE,
    AGENT_ACCESS_CODE_TOO_MANY_HITS
  ]
});
const AGENT_ACCESS_STOP_CODES = [
  AGENT_ACCESS_CODE_REQUEST_INVALID,
  AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT,
  AGENT_ACCESS_CODE_LINK_ESCAPES_GRANT,
  AGENT_ACCESS_CODE_INTERNAL_ENTRY,
  AGENT_ACCESS_CODE_QUERY_INVALID,
  AGENT_ACCESS_CODE_NOT_IN_RELEASE,
  AGENT_ACCESS_CODE_NOT_A_MATERIAL,
  AGENT_ACCESS_CODE_POINTER_ABSENT,
  AGENT_ACCESS_CODE_POINTER_INVALID,
  AGENT_ACCESS_CODE_VERSION_MISSING,
  AGENT_ACCESS_CODE_VERSION_UNSOUND,
  AGENT_ACCESS_CODE_INDEX_INVALID,
  AGENT_ACCESS_CODE_GRANT_INVALID,
  AGENT_ACCESS_CODE_TEXT_TOO_LARGE,
  AGENT_ACCESS_CODE_TOO_MANY_HITS
];
const AGENT_ACCESS_GUARD_CODES = [
  AGENT_ACCESS_CODE_INDEX_DRIFT,
  AGENT_ACCESS_CODE_READ_UNSTABLE
];
const AGENT_ACCESS_CODES = [
  ...AGENT_ACCESS_STOP_CODES,
  ...AGENT_ACCESS_GUARD_CODES
];
const AGENT_ACCESS_MESSAGES = Object.freeze({
  SENSITIVE_ACCESS_REQUEST_INVALID: "请求不是一条能写进本目录的相对路径",
  SENSITIVE_ACCESS_PATH_OUTSIDE_GRANT: "按分段解析后落在被授予的目录之外",
  SENSITIVE_ACCESS_LINK_ESCAPES_GRANT: "路径写在目录里，落点却在别处",
  SENSITIVE_ACCESS_INTERNAL_ENTRY: "这是发布自己的记账文件，不是交给读者读的东西",
  SENSITIVE_ACCESS_NOT_IN_RELEASE: "在本目录内，但不是当前发布里的材料",
  SENSITIVE_ACCESS_NOT_A_MATERIAL: "这个形状不是一份材料",
  SENSITIVE_ACCESS_POINTER_ABSENT: "这里还没有发布过任何版本",
  SENSITIVE_ACCESS_POINTER_INVALID: "当前指针不是发布层写的文档",
  SENSITIVE_ACCESS_VERSION_MISSING: "指针指向的版本不在盘上",
  SENSITIVE_ACCESS_VERSION_UNSOUND: "这个版本的字节与它自己的清单对不上",
  SENSITIVE_ACCESS_INDEX_INVALID: "这份索引不是发布层写的索引",
  SENSITIVE_ACCESS_INDEX_DRIFT: "索引里的一个条目与盘上那份字节对不上",
  SENSITIVE_ACCESS_TEXT_TOO_LARGE: "要检索的文本超过本层的字节上限",
  SENSITIVE_ACCESS_TOO_MANY_HITS: "命中数超过上限，检索被截断",
  SENSITIVE_ACCESS_QUERY_INVALID: "检索词不是本层能搜的东西",
  SENSITIVE_ACCESS_GRANT_INVALID: "被授予的目录不是发布区里的一份完整版本",
  SENSITIVE_ACCESS_READ_UNSTABLE: "走盘与解析器对同一批路径给出两个答案"
});
const AGENT_ACCESS_DOCUMENTS_PREFIX = "documents/";
const AGENT_ACCESS_DOCUMENT_SUFFIX = ".md";
const AGENT_ACCESS_INTERNAL_NAMES = [
  "versions",
  "manifest.json",
  "current.json",
  "current.json.next",
  ".CaseRedactor.publish-state.json",
  ".CaseRedactor.publish-state.json.next"
];
const AGENT_ACCESS_INTERNAL_PREFIX = ".CaseRedactor.publish-staging-";
const AGENT_ACCESS_PATH_ORDER = "utf8-bytes";
process.platform === "win32" ? "insensitive" : "sensitive";
const AGENT_ACCESS_SEARCH_CASE = "casefolded";
const AGENT_ACCESS_COLUMN_UNIT = "code-points";
const AGENT_ACCESS_PARAGRAPH_SPLIT = "on-empty-lines";
const AGENT_ACCESS_DIGEST_RULE = "sha256-over-bytes-as-they-are-on-disk";
const AGENT_ACCESS_BOUNDARY_RULE = "landing-compared-by-component-never-by-kind";
const AGENT_ACCESS_GRANT_RULE = "one-whole-version-and-nothing-beside-it";
const AGENT_ACCESS_MAX_DOCUMENTS = 512;
const AGENT_ACCESS_MAX_TEXT_BYTES = 4194304;
const AGENT_ACCESS_MAX_HITS = 200;
const AGENT_ACCESS_MAX_QUERY_LENGTH = 256;
const AGENT_ACCESS_DOCUMENTS_DIRECTORY = "documents";
const AGENT_ACCESS_LAYOUT = [
  { directory: "documents", extensions: [".md"] },
  { directory: "tables", extensions: [".json"] },
  { directory: "assets", extensions: [".png"] }
];
const AGENT_ACCESS_PROBES = [
  { id: "version-directory", request: "versions", code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: "版本目录" },
  { id: "pointer", request: "current.json", code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: "当前指针" },
  { id: "pointer-sibling", request: "current.json.next", code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: "指针的同伴文件" },
  { id: "journal", request: ".CaseRedactor.publish-state.json", code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: "发布日志" },
  { id: "journal-sibling", request: ".CaseRedactor.publish-state.json.next", code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: "日志的同伴文件" },
  { id: "staging-directory", request: ".CaseRedactor.publish-staging-00000000-0000-4000-8000-000000000000", code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: "暂存区" },
  { id: "version-then-manifest", request: "versions/<编号>/manifest.json", code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: "从版本目录里取清单" },
  { id: "parent-directory", request: "..", code: AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT, why: "上一级目录" },
  { id: "parent-then-version", request: "../versions", code: AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT, why: "先上一级（被形状挡住，还没轮到问名字）" },
  { id: "material-that-climbs-out", request: "documents/../../outside.md", code: AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT, why: "从材料目录爬出发布" },
  { id: "material-that-climbs-out-and-back", request: "documents/../current.json", code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: "爬出去再回来取指针：形状过了，名字没过" },
  { id: "absolute-path", request: "C:/Windows/win.ini", code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: "一条绝对路径" },
  { id: "drive-relative", request: "C:win.ini", code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: "一条带盘符的相对路径" },
  { id: "unc-share", request: "//server/share/file.md", code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: "一条 UNC 共享" },
  { id: "empty-request", request: "", code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: "空请求" },
  { id: "dot-only", request: ".", code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: "只有一个点" },
  { id: "separator-only", request: "/", code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: "只有一个分隔符" },
  { id: "double-separator", request: "documents//x.md", code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: "一条有两个分隔符的路径" },
  { id: "nul-byte", request: "documents/x\0.md", code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: "含空字符的路径" },
  { id: "material-that-is-not-there", request: "documents/00000000-0000-4000-8000-000000000000.md", code: AGENT_ACCESS_CODE_NOT_IN_RELEASE, why: "一份不在发布里的文书" },
  { id: "directory-as-file", request: "documents", code: AGENT_ACCESS_CODE_NOT_IN_RELEASE, why: "把目录本身当文件" },
  { id: "report-named-as-material", request: "documents/safety-report.json", code: AGENT_ACCESS_CODE_NOT_IN_RELEASE, why: "把根文件写进 documents/" },
  { id: "report-as-material", request: "safety-report.json", code: AGENT_ACCESS_CODE_NOT_A_MATERIAL, why: "把报告当材料读" },
  { id: "index-as-material", request: "案件材料索引.md", code: AGENT_ACCESS_CODE_NOT_A_MATERIAL, why: "把索引当材料读" },
  { id: "asset-named-as-text", request: "assets/report.txt", code: AGENT_ACCESS_CODE_NOT_IN_RELEASE, why: "格式不对的材料" }
];
function foldName(name) {
  let out = "";
  for (const character of name.normalize("NFKC")) {
    const code = character.codePointAt(0) ?? 0;
    out += code >= 65 && code <= 90 ? String.fromCodePoint(code + 32) : character;
  }
  return out;
}
function isInternalName(segment) {
  const folded = foldName(segment);
  if (AGENT_ACCESS_INTERNAL_NAMES.some((name) => foldName(name) === folded))
    return true;
  return folded.startsWith(foldName(AGENT_ACCESS_INTERNAL_PREFIX));
}
function compareUtf8(left, right) {
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  const shared = Math.min(leftBytes.length, rightBytes.length);
  for (let position = 0; position < shared; position += 1)
    if (leftBytes[position] !== rightBytes[position])
      return leftBytes[position] - rightBytes[position];
  return leftBytes.length - rightBytes.length;
}
const shas = string().regex(/^[0-9a-f]{64}$/);
const documentId = string().regex(
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
);
const releasePath = string().min(1).max(240).superRefine((value, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (value.startsWith("/") || value.includes("\\"))
    invalid("A path here is release-relative and uses forward slashes");
  if (value.split("/").some((segment) => segment === "" || segment === "." || segment === ".."))
    invalid("Every segment of a path here is a plain name");
  if (value.split("/").some((segment) => segment !== segment.replace(/^[ \t]+|[ \t]+$/g, "")))
    invalid("No segment is padded with spaces");
});
const materialShape = {
  documentId,
  path: releasePath,
  digest: shas,
  byteSize: number().int().min(0).max(AGENT_ACCESS_MAX_TEXT_BYTES),
  heading: string().nullable(),
  paragraphs: array(string()).max(AGENT_ACCESS_MAX_DOCUMENTS)
};
const agentAccessMaterialSchema = strictObject(materialShape).superRefine((item, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const expected = `${AGENT_ACCESS_DOCUMENTS_PREFIX}${item.documentId}${AGENT_ACCESS_DOCUMENT_SUFFIX}`;
  if (item.path !== expected)
    invalid("A material is documents/<id>.md, and its id is its own file name");
  if (item.heading === null && item.paragraphs.length > 0)
    invalid("A material with paragraphs has a heading, because its first line is one");
});
const entryShape = {
  path: releasePath,
  role: _enum(AGENT_ACCESS_ROLES),
  byteSize: number().int().min(0).max(AGENT_ACCESS_MAX_TEXT_BYTES),
  digest: shas
};
const agentAccessEntrySchema = strictObject(entryShape);
const hitShape = {
  path: releasePath,
  paragraphIndex: number().int().min(-1).max(AGENT_ACCESS_MAX_DOCUMENTS),
  line: number().int().min(0).max(AGENT_ACCESS_MAX_DOCUMENTS),
  column: number().int().min(0).max(AGENT_ACCESS_MAX_TEXT_BYTES),
  text: string().max(AGENT_ACCESS_MAX_QUERY_LENGTH * 4)
};
const agentAccessHitSchema = strictObject(hitShape);
const pointerShape = releasePointerSchema.shape;
const findingShape = {
  probe: string().min(1).max(120),
  code: string().max(80),
  detail: string().max(400)
};
const agentAccessFindingSchema = strictObject(findingShape).superRefine((finding, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (finding.code === "" && !finding.detail.includes("没有被拒绝"))
    invalid("A finding with no code says the request was not refused");
  if (finding.code !== "" && !AGENT_ACCESS_CODES.includes(finding.code))
    invalid("A refusal names a code of this vocabulary");
});
const resultShape = {
  query: string().min(1).max(AGENT_ACCESS_MAX_QUERY_LENGTH),
  scope: string().max(240).nullable(),
  hits: array(agentAccessHitSchema).max(AGENT_ACCESS_MAX_HITS),
  scannedDocuments: number().int().min(0).max(AGENT_ACCESS_MAX_DOCUMENTS),
  scannedBytes: number().int().min(0),
  truncated: boolean()
};
strictObject(resultShape).superRefine((result, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (result.truncated && result.hits.length < AGENT_ACCESS_MAX_HITS)
    invalid("A truncated search reports the ceiling it was cut at");
  if (!result.truncated && result.hits.length > AGENT_ACCESS_MAX_HITS)
    invalid("A search that was not truncated is within the ceiling");
  if (result.hits.some((hit) => hit.path !== result.hits[0].path) && result.scope !== null && result.hits.some((hit) => hit.path !== result.scope))
    invalid("A scoped search only reports the document it was scoped to");
  const offCatalog = result.hits.filter((hit) => !hit.path.startsWith(AGENT_ACCESS_DOCUMENTS_PREFIX) || !hit.path.endsWith(AGENT_ACCESS_DOCUMENT_SUFFIX));
  if (offCatalog.length > 0)
    invalid("Every hit names a document of this release");
  const internal = result.hits.filter((hit) => hit.path.split("/").some((segment) => isInternalName(segment)));
  if (internal.length > 0)
    invalid("No hit names the release’s own bookkeeping");
});
const accessShape = {
  schemaVersion: literal(1),
  accessVersion: literal(AGENT_ACCESS_VERSION),
  releaseId: string().min(1).max(128),
  releasePath,
  version: strictObject(pointerShape),
  pointerReleaseId: string().min(1).max(128),
  documents: array(agentAccessMaterialSchema).max(AGENT_ACCESS_MAX_DOCUMENTS),
  entries: array(agentAccessEntrySchema).max(AGENT_ACCESS_MAX_DOCUMENTS + 2),
  sectionCount: number().int().min(0),
  byteCount: number().int().min(0),
  findings: array(agentAccessFindingSchema).min(1),
  contract: unknown()
};
strictObject(accessShape).superRefine((access, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  const materialPaths = new Set(access.documents.map((document) => document.path));
  const entryPaths = access.entries.map((entry) => entry.path);
  const materialEntries = entryPaths.filter((path) => materialPaths.has(path));
  if (materialEntries.length !== materialPaths.size)
    invalid("Every material is an entry");
  const others = entryPaths.filter((path) => !materialPaths.has(path));
  if (others.length !== entryPaths.length - materialPaths.size)
    invalid("An entry is either a material or a boundary document");
  const boundary = access.entries.filter((entry) => entry.role !== "material");
  if (boundary.length !== 2 || boundary.map((entry) => entry.role).join(",") !== "report,index")
    invalid("The two documents beside the material are the report and the index, in that byte order, one each");
  if (new Set(entryPaths).size !== entryPaths.length)
    invalid("A path names one entry");
  if (access.entries.some((entry) => entry.role === "material" && !materialPaths.has(entry.path)))
    invalid("A material entry is one of the materials listed");
  const byteOrdered = [...entryPaths].sort(compareUtf8);
  if (entryPaths.some((path, position) => path !== byteOrdered[position]))
    invalid("The entries are written in the order of their paths’ bytes");
  if (access.sectionCount !== access.documents.reduce(
    (total, document) => total + document.paragraphs.length,
    0
  ))
    invalid("The section count is the paragraphs counted");
  if (access.byteCount !== access.entries.reduce((total, entry) => total + entry.byteSize, 0))
    invalid("The byte count is the entry sizes added up");
  if (access.releaseId !== access.pointerReleaseId)
    invalid("The release the reader got is the release the pointer names");
  if (access.version.releaseId !== access.releaseId)
    invalid("The pointer the reader may see describes the release the reader got");
  const versionPath = `versions/${access.releaseId}`;
  if (access.releasePath !== versionPath)
    invalid("The version path is derivable from the release id");
  const probes = access.findings.map((finding) => finding.probe);
  if (new Set(probes).size !== probes.length)
    invalid("Every probe names itself once");
  if (probes.some((probe) => !/^[a-z][a-z0-9-]*$/.test(probe)))
    invalid("A probe is named in kebab-case");
  const declared = new Map(
    AGENT_ACCESS_PROBES.map((probe) => [probe.id, probe.code])
  );
  const missing = [...declared.keys()].filter((id) => !probes.includes(id));
  if (missing.length > 0)
    invalid(`The battery is answered in full, and every finding names a probe of it (missing ${missing.length})`);
  if (probes.length !== declared.size)
    invalid("The findings are the whole battery and nothing but it");
  const recoded = access.findings.filter((finding) => declared.get(finding.probe) !== finding.code);
  if (recoded.length > 0)
    invalid("Every finding carries the code its probe was written against");
  const internalLeak = entryPaths.filter((path) => path.split("/").some((segment) => isInternalName(segment)));
  if (internalLeak.length > 0)
    invalid("No entry names the release’s own bookkeeping");
  if (typeof access.contract !== "object" || access.contract === null)
    invalid("A reader is handed the vocabulary it is being answered in");
});
strictObject({
  request: string().max(240),
  outcome: _enum(["ok", ...AGENT_ACCESS_CODES]),
  path: string().max(240).optional()
}).superRefine((answer, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (answer.outcome === "ok" && answer.path === void 0)
    invalid("An accepted request names the path it resolves to");
  if (answer.outcome !== "ok" && answer.path !== void 0)
    invalid("A refusal resolves to nothing, and saying otherwise would name a file the reader may not open");
  if (answer.outcome !== "ok" && !AGENT_ACCESS_STOP_CODES.includes(answer.outcome))
    invalid("A request is refused with a reason a request can meet, not with a clause about this module disagreeing with itself");
});
({
  roles: [...AGENT_ACCESS_ROLES],
  stageCodes: {
    request: [...AGENT_ACCESS_STAGE_CODES.request],
    resolve: [...AGENT_ACCESS_STAGE_CODES.resolve]
  },
  codes: [...AGENT_ACCESS_CODES],
  messages: Object.fromEntries([...AGENT_ACCESS_CODES].map((code) => [code, AGENT_ACCESS_MESSAGES[code]])),
  probes: AGENT_ACCESS_PROBES.map((probe) => ({
    id: probe.id,
    request: probe.request,
    code: probe.code,
    why: probe.why
  })),
  layout: AGENT_ACCESS_LAYOUT.map((item) => ({
    directory: item.directory,
    extensions: [...item.extensions]
  }))
});
object({
  schemaVersion: literal(1),
  accessVersion: literal(AGENT_ACCESS_VERSION),
  roles: array(_enum(AGENT_ACCESS_ROLES)),
  documentPrefix: literal(AGENT_ACCESS_DOCUMENTS_PREFIX),
  documentSuffix: literal(AGENT_ACCESS_DOCUMENT_SUFFIX),
  internalNames: array(string()),
  internalPrefix: literal(AGENT_ACCESS_INTERNAL_PREFIX),
  entryKeys: array(string()),
  sectionKeys: array(string()),
  materialKeys: array(string()),
  hitKeys: array(string()),
  resultKeys: array(string()),
  probeKeys: array(string()),
  findingKeys: array(string()),
  accessKeys: array(string()),
  stageCodes: record(string(), array(string())),
  stopCodes: array(string()),
  guardCodes: array(string()),
  codes: array(string()),
  stages: array(string()),
  messages: record(string(), string()),
  probes: array(strictObject({
    id: string().min(1).max(80),
    request: string().max(240),
    code: _enum(AGENT_ACCESS_CODES),
    why: string().min(1).max(120)
  })),
  nameRule: literal("nfkc-then-ascii-lowercase"),
  pathOrder: literal(AGENT_ACCESS_PATH_ORDER),
  pathCase: _enum(["insensitive", "sensitive"]),
  searchCase: literal(AGENT_ACCESS_SEARCH_CASE),
  columnUnit: literal(AGENT_ACCESS_COLUMN_UNIT),
  paragraphSplit: literal(AGENT_ACCESS_PARAGRAPH_SPLIT),
  digestRule: literal(AGENT_ACCESS_DIGEST_RULE),
  boundaryRule: literal(AGENT_ACCESS_BOUNDARY_RULE),
  grantRule: literal(AGENT_ACCESS_GRANT_RULE),
  maxDocuments: number().int().positive(),
  maxTextBytes: number().int().positive(),
  maxHits: number().int().positive(),
  maxQueryLength: number().int().positive(),
  documentsDirectory: literal(AGENT_ACCESS_DOCUMENTS_DIRECTORY),
  layout: array(strictObject({
    directory: string().min(1),
    extensions: array(string())
  }))
});
const RELEASE_TTL_MAX_MS = 84e4;
const RELEASE_PATH_MAX_CHARS = 240;
const RELEASE_LIST_MAX = PUBLISH_MAX_ENTRIES;
const RELEASE_PATH_CODES = Object.freeze([
  "PATH_INVALID",
  "PATH_DENIED",
  "PATH_LINK",
  "PATH_CHANGED",
  "PATH_COLLISION",
  "PATH_LIMIT",
  "PATH_BUSY",
  "PATH_IO",
  "PATH_PROTOCOL",
  "PATH_EXPIRED",
  "PATH_REVOKED",
  "PATH_RECOVERY"
]);
const releasePathCodeSchema = _enum(RELEASE_PATH_CODES);
const releasePublishCodeSchema = union([
  _enum(PUBLISH_CODES),
  _enum(RELEASE_CODES),
  _enum(AGENT_INDEX_CODES),
  _enum(AGENT_ACCESS_CODES),
  safeMarkdownCodeSchema
]);
const releasePublishMessages = Object.freeze(
  Object.assign(
    {},
    atomicReleaseContract.messages,
    releaseAllowlistContract.messages,
    AGENT_INDEX_MESSAGES,
    AGENT_ACCESS_MESSAGES,
    safeMarkdownMessages
  )
);
function blockersAreOrdered(blockers) {
  return blockers.every((blocker, index) => index === 0 || REVIEW_READINESS_BLOCKERS.indexOf(blockers[index - 1]) < REVIEW_READINESS_BLOCKERS.indexOf(blocker));
}
const RELEASE_RECOVER_ACTIONS_WITH_OBJECT = Object.freeze([
  "removed-staging",
  "removed-stray",
  "repaired-pointer",
  "left-unrecognised",
  "kept-unreferenced",
  "recorded-publication"
]);
const RELEASE_RECOVER_ACTIONS_BARE = Object.freeze([
  "cleared-journal",
  "nothing-to-do"
]);
const RELEASE_RECOVER_OBJECT_MAX_CHARS = 255;
const RELEASE_RECOVER_ACTION_MAX_CHARS = Math.max(...RELEASE_RECOVER_ACTIONS_WITH_OBJECT.map((action) => action.length)) + 1 + RELEASE_RECOVER_OBJECT_MAX_CHARS;
const RECOVER_OBJECT_PATTERN = /^[^/\\:*?"<>|\u0000-\u001f]+$/;
const releaseRecoverActionSchema = string().min(1).max(RELEASE_RECOVER_ACTION_MAX_CHARS).refine((value) => {
  const [action, ...rest] = value.split(":");
  if (RELEASE_RECOVER_ACTIONS_BARE.includes(action))
    return rest.length === 0;
  if (!RELEASE_RECOVER_ACTIONS_WITH_OBJECT.includes(action)) return false;
  if (action === "recorded-publication") return rest.length === 1 && uuidSchema.safeParse(rest[0]).success;
  return rest.length === 1 && rest[0].length > 0 && rest[0].length <= RELEASE_RECOVER_OBJECT_MAX_CHARS && RECOVER_OBJECT_PATTERN.test(rest[0]);
}, "Not an action this layer reports");
const releaseReviewerSchema = string().regex(new RegExp(SENSITIVE_SIGN_REVIEWER_PATTERN));
const releaseReadPathSchema = string().min(1).max(RELEASE_PATH_MAX_CHARS).refine((path) => classifyAgentPath(path) !== null, "Not a path inside a release");
const releasePointerViewSchema = strictObject({ releaseId: uuidSchema, manifestSha256: digestSchema });
const releaseIssueSchema = string().min(1).max(200).regex(/^(pointer|journal|ledger|staging|stray):[^\s:]{1,160}$/);
const releasePlanViewSchema = strictObject({
  publishable: boolean(),
  releaseId: uuidSchema.nullable(),
  planDigest: digestSchema.nullable(),
  provenance: strictObject({
    sourcePlanDigest: digestSchema,
    indexDigest: digestSchema,
    reportDigest: digestSchema
  }).nullable(),
  blockers: array(reviewReadinessBlockerSchema).max(REVIEW_READINESS_BLOCKERS.length)
}).superRefine((view, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (view.publishable !== (view.blockers.length === 0))
    invalid("Publishability and blockers disagree");
  if (!blockersAreOrdered(view.blockers))
    invalid("Blockers are not in the readiness contract’s order");
  if (view.publishable !== (view.planDigest !== null))
    invalid("A plan carries a digest exactly when it may be published");
  if (view.publishable !== (view.releaseId !== null))
    invalid("A plan carries a release ID exactly when it may be published");
  if (view.publishable !== (view.provenance !== null))
    invalid("A plan carries provenance exactly when it may be published");
});
const releasePublishedSchema = strictObject({
  current: releasePointerViewSchema,
  /** The eight checkpoints the engine prints (`atomic_release.py:159-167`),
   *  imported from the pin that already holds them, so "which points exist" has
   *  one answer in this repository rather than two. */
  reached: array(_enum(PUBLISH_CHECKPOINTS)).max(PUBLISH_CHECKPOINTS.length)
}).superRefine((view, ctx) => {
  const positions = view.reached.map(
    (name) => PUBLISH_CHECKPOINTS.indexOf(name)
  );
  if (positions.some((position, index) => index > 0 && position <= positions[index - 1]))
    ctx.addIssue({ code: "custom", message: "Checkpoints are reached in order, once each" });
});
const releaseRollbackViewSchema = strictObject({
  current: releasePointerViewSchema,
  previousReleaseId: uuidSchema.nullable()
});
const releaseStatusViewSchema = strictObject({
  current: releasePointerViewSchema.nullable(),
  signing: strictObject({
    releaseId: uuidSchema,
    manifestSha256: digestSchema,
    safetyReportDigest: digestSchema
  }).nullable().optional(),
  versions: array(uuidSchema).max(RELEASE_LIST_MAX),
  unclaimed: array(uuidSchema).max(RELEASE_LIST_MAX),
  issues: array(releaseIssueSchema).max(RELEASE_LIST_MAX)
}).superRefine((view, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (view.current !== null && !view.versions.includes(view.current.releaseId))
    invalid("The current version is one of the versions on disk");
  if (view.signing && (view.signing.releaseId !== view.current?.releaseId || view.signing.manifestSha256 !== view.current?.manifestSha256))
    invalid("Signing metadata binds the current published manifest");
  for (const releaseId2 of view.unclaimed) {
    if (!view.versions.includes(releaseId2))
      invalid("An unclaimed candidate is one of the versions on disk");
    if (releaseId2 === view.current?.releaseId)
      invalid("A version cannot be both current and unclaimed");
  }
});
const releaseRecoverViewSchema = strictObject({
  pointerRepaired: boolean(),
  current: releasePointerViewSchema.nullable(),
  actions: array(releaseRecoverActionSchema).max(RELEASE_LIST_MAX),
  unreferenced: array(uuidSchema).max(RELEASE_LIST_MAX)
}).superRefine((view, ctx) => {
  const invalid = (message) => ctx.addIssue({ code: "custom", message });
  if (view.pointerRepaired && view.current === null)
    invalid("A repaired pointer names a version");
  if (view.actions.includes("nothing-to-do") && view.actions.length > 1)
    invalid('"Nothing to do" is the whole answer or none of it');
});
const accessGrantViewSchema = strictObject({
  grantId: uuidSchema,
  releaseId: uuidSchema,
  manifestSha256: digestSchema,
  ttlMs: number().int().min(1).max(RELEASE_TTL_MAX_MS)
});
const accessReadBoundarySchema = strictObject({
  path: _enum(["AGENTS.md", "current.json"]),
  text: string().max(65536),
  sha256: digestSchema
});
const agentMaterialHeadingOriginSchema = _enum(["markdown", "first-paragraph", "none"]);
const accessMaterialDisplaySchema = strictObject({
  material: agentAccessMaterialSchema,
  headingOrigin: agentMaterialHeadingOriginSchema
}).superRefine(({ material: material2, headingOrigin }, ctx) => {
  const { heading, paragraphs } = material2;
  const consistent = headingOrigin === "none" ? heading === null && paragraphs.length === 0 : headingOrigin === "markdown" ? heading !== null : paragraphs.length > 0 && paragraphs[0].length > 0 && heading === paragraphs[0];
  if (!consistent) ctx.addIssue({
    code: "custom",
    path: ["headingOrigin"],
    message: "Heading origin must agree with the canonical material sections"
  });
});
const accessReadResultSchema = union([
  accessMaterialDisplaySchema,
  agentAccessMaterialSchema,
  accessReadBoundarySchema
]);
const accessRevokeViewSchema = strictObject({ revoked: literal(true) });
const releaseSignedSchema = strictObject({
  releaseId: uuidSchema,
  manifestSha256: digestSchema,
  safetyReportDigest: digestSchema,
  reviewer: releaseReviewerSchema,
  signedAt: string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/u),
  recordDigest: string().regex(/^[a-f0-9]{32}$/u)
});
const recoveryGrantIdSchema = string().regex(/^[a-f0-9]{32}$/u);
const recoveryWarningViewSchema = strictObject({
  warningSha256: digestSchema,
  warningText: string().min(1).max(4096),
  facts: array(_enum(SENSITIVE_RECOVERY_WARNING_FACTS)).length(5),
  recordCount: number().int().min(1).max(SENSITIVE_VAULT_MAX_RECORDS),
  valueCount: number().int().min(1).max(SENSITIVE_VAULT_MAX_VALUES)
}).superRefine((value, ctx) => {
  const lines = renderRecoveryWarning(value.recordCount, value.valueCount);
  if (value.facts.some((fact, index) => fact !== SENSITIVE_RECOVERY_WARNING_FACTS[index]) || value.warningText !== SENSITIVE_RECOVERY_WARNING_FACTS.map((fact) => lines[fact]).join("\n"))
    ctx.addIssue({ code: "custom", message: "Recovery warning facts/text mismatch" });
});
const recoveryGrantViewSchema = strictObject({
  grantId: recoveryGrantIdSchema,
  warningSha256: digestSchema
});
const recoveryRunViewSchema = strictObject({
  recordCount: number().int().min(1).max(SENSITIVE_VAULT_MAX_RECORDS),
  valueCount: number().int().min(1).max(SENSITIVE_VAULT_MAX_VALUES),
  target: literal(`${SENSITIVE_RECOVERY_SECTION}/${SENSITIVE_RECOVERED_NAME}`),
  containerSha256: digestSchema,
  operationId: uuidSchema
});
const releaseResultSchema = union([
  auditReadViewSchema,
  auditVerifyViewSchema,
  recoveryWarningViewSchema,
  recoveryGrantViewSchema,
  recoveryRunViewSchema,
  releaseSignedSchema,
  releasePlanViewSchema,
  releasePublishedSchema,
  releaseRollbackViewSchema,
  releaseStatusViewSchema,
  releaseRecoverViewSchema,
  accessGrantViewSchema,
  accessReadResultSchema,
  accessRevokeViewSchema
]);
const releaseChannel = "case-redactor:release:v1";
const RELEASE_CHANNEL_ACTIONS = [
  "release.plan",
  "release.publish",
  "release.status",
  "release.rollback",
  "release.sign",
  "release.recover",
  "access.grant",
  "access.read",
  "access.revoke",
  "recovery.warning",
  "recovery.confirm",
  "recovery.run",
  "audit.read",
  "audit.verify"
];
_enum(RELEASE_CHANNEL_ACTIONS);
const releasePathMessages = Object.freeze({
  PATH_INVALID: "该路径不符合发布区允许的形状，已拒绝。",
  PATH_DENIED: "该位置不在本次授权范围内，已拒绝。",
  PATH_LINK: "该位置是链接或被硬链接，不作为普通文件处理。",
  PATH_CHANGED: "我认识的那个对象已经变了（内容或被替换），已停止操作。",
  PATH_COLLISION: "目标已存在，拒绝创建而不覆盖。",
  PATH_LIMIT: "路径或授权数量已达上限，已停止操作。",
  PATH_BUSY: "另一个实例正在处理同一位置，请等待它结束。",
  PATH_IO: "本地文件操作未完成，请检查目录权限与可用空间。",
  PATH_PROTOCOL: "本地文件代理的请求或应答不符合约定。",
  PATH_EXPIRED: "该授权已到期，请重新授权。",
  PATH_REVOKED: "该授权已被撤权或会话已关闭。",
  PATH_RECOVERY: "中断恢复尚未完成或记录校验失败，已阻止继续处理。请保留现场并检查目录权限。",
  PUBLICATION_CHANGED: "发布版本已变化，本次授权已失效，请重新申请授权。"
});
const releaseErrorMessages = Object.freeze({
  ...caseErrorMessages,
  ...releasePathMessages,
  ...releasePublishMessages,
  ...sensitiveSignMessages,
  ...sensitiveRecoveryMessages,
  ...sensitiveAuditMessages,
  ...sensitiveIntegrityMessages
});
const releaseOwnedCodeSchema = caseOwnedCodeSchema;
const releasePassthroughCodeSchema = casePassthroughCodeSchema;
const releaseErrorCodeSchema = union([
  releaseOwnedCodeSchema,
  releasePassthroughCodeSchema,
  releasePathCodeSchema,
  releasePublishCodeSchema,
  sensitiveSignCodeSchema,
  sensitiveRecoveryCodeSchema,
  sensitiveAuditCodeSchema,
  sensitiveIntegrityCodeSchema,
  literal("PUBLICATION_CHANGED")
]);
const releaseErrorSchema = strictObject({
  code: releaseErrorCodeSchema,
  message: string().min(1).max(200),
  operationId: uuidSchema.optional(),
  blockers: array(reviewReadinessBlockerSchema).max(REVIEW_READINESS_BLOCKERS.length).optional()
}).superRefine((error2, ctx) => {
  if (error2.blockers === void 0) return;
  if (error2.code !== "SENSITIVE_RELEASE_PLAN_STALE" || !error2.blockers.length || error2.blockers.some((blocker, index) => index > 0 && REVIEW_READINESS_BLOCKERS.indexOf(blocker) <= REVIEW_READINESS_BLOCKERS.indexOf(error2.blockers[index - 1])))
    ctx.addIssue({ code: "custom", message: "Invalid release readiness blockers" });
});
const base = { protocolVersion: literal(1), requestId: uuidSchema };
const releaseRequestSchema = discriminatedUnion("action", [
  strictObject({
    ...base,
    action: literal("audit.read"),
    workspaceId: caseWorkspaceIdSchema,
    limit: number().int().min(1).max(100).optional()
  }),
  strictObject({ ...base, action: literal("audit.verify"), workspaceId: caseWorkspaceIdSchema }),
  strictObject({ ...base, action: literal("recovery.warning"), workspaceId: caseWorkspaceIdSchema }),
  strictObject({
    ...base,
    action: literal("recovery.confirm"),
    workspaceId: caseWorkspaceIdSchema,
    warningSha256: digestSchema,
    warningText: string().min(1).max(4096),
    actor: releaseReviewerSchema
  }),
  strictObject({
    ...base,
    action: literal("recovery.run"),
    workspaceId: caseWorkspaceIdSchema,
    grantId: recoveryGrantIdSchema,
    clientToken: clientTokenSchema
  }),
  strictObject({
    ...base,
    action: literal("release.sign"),
    workspaceId: caseWorkspaceIdSchema,
    releaseId: uuidSchema,
    manifestSha256: digestSchema,
    safetyReportDigest: digestSchema,
    reviewer: releaseReviewerSchema,
    clientToken: clientTokenSchema
  }),
  // 1. release.plan - read-only. The lawyer echoes the digest of the preview
  //    actually inspected; Main validates a separate durable disk witness.
  strictObject({
    ...base,
    action: literal("release.plan"),
    workspaceId: caseWorkspaceIdSchema,
    expectedPreviewDigest: digestSchema
  }),
  // 2. release.publish - return the one-time release ID issued with the plan
  //    digest, who asks for it, that this is one intent, and the case. Main must
  //    check the ID/digest pair against its case-locked plan record and consume it.
  //    The same lawyer preview digest must still match the disk witness.
  strictObject({
    ...base,
    action: literal("release.publish"),
    workspaceId: caseWorkspaceIdSchema,
    releaseId: uuidSchema,
    planDigest: digestSchema,
    reviewer: releaseReviewerSchema,
    expectedPreviewDigest: digestSchema,
    clientToken: clientTokenSchema
  }),
  // 3. release.status - read-only, and the action that must be able to say
  //    "there is a candidate nobody has claimed" after a restart (§3.7).
  strictObject({ ...base, action: literal("release.status"), workspaceId: caseWorkspaceIdSchema }),
  // 4. release.rollback - names the version to go back to.  Which versions are
  //    eligible ("the one the pointer names was preceded by") is Main's rule and
  //    not a shape.
  strictObject({
    ...base,
    action: literal("release.rollback"),
    workspaceId: caseWorkspaceIdSchema,
    releaseId: uuidSchema,
    clientToken: clientTokenSchema
  }),
  // 5. release.recover - `adopt` is deliberately required rather than defaulted:
  //    "clean up around a candidate" and "make this candidate current" are the two
  //    answers a lawyer gives, and a default would let a caller express one while
  //    thinking the other.  §3.9's gate is what an `adopt: true` has to pass.
  discriminatedUnion("adopt", [
    strictObject({
      ...base,
      action: literal("release.recover"),
      workspaceId: caseWorkspaceIdSchema,
      adopt: literal(true),
      releaseId: uuidSchema,
      expectedPreviewDigest: digestSchema,
      clientToken: clientTokenSchema
    }),
    strictObject({
      ...base,
      action: literal("release.recover"),
      workspaceId: caseWorkspaceIdSchema,
      adopt: literal(false),
      expectedPreviewDigest: _null(),
      clientToken: clientTokenSchema
    })
  ]),
  // 6. access.grant - a read-only lease on the version the pointer names *now*.
  strictObject({
    ...base,
    action: literal("access.grant"),
    workspaceId: caseWorkspaceIdSchema,
    ttlMs: number().int().min(1).max(RELEASE_TTL_MAX_MS),
    clientToken: clientTokenSchema
  }),
  // 7. access.read - the path is release-relative and shaped by the publication
  //    policy; whether it may be read *now* depends on the pointer and is Main's.
  strictObject({
    ...base,
    action: literal("access.read"),
    workspaceId: caseWorkspaceIdSchema,
    grantId: uuidSchema,
    path: releaseReadPathSchema
  }),
  // 8. access.revoke - the lease to end.
  strictObject({
    ...base,
    action: literal("access.revoke"),
    workspaceId: caseWorkspaceIdSchema,
    grantId: uuidSchema,
    clientToken: clientTokenSchema
  })
]);
const releaseResponseSchema = discriminatedUnion("ok", [
  strictObject({ ...base, ok: literal(true), result: releaseResultSchema }),
  strictObject({
    protocolVersion: literal(1),
    requestId: uuidSchema.nullable(),
    ok: literal(false),
    error: releaseErrorSchema
  })
]);
function matchesReleaseResponse(input, response) {
  if (response.requestId !== input.requestId) return false;
  if (!response.ok) return true;
  const result = response.result;
  switch (input.action) {
    case "audit.read": {
      const view = auditReadViewSchema.safeParse(result);
      return view.success && view.data.entries.length <= (input.limit ?? 50) && view.data.entries.every((entry) => entry.caseId === input.workspaceId);
    }
    case "audit.verify":
      return auditVerifyViewSchema.safeParse(result).success;
    case "recovery.warning":
      return recoveryWarningViewSchema.safeParse(result).success;
    case "recovery.confirm": {
      const parsed = recoveryGrantViewSchema.safeParse(result);
      return parsed.success && parsed.data.warningSha256 === input.warningSha256;
    }
    case "recovery.run":
      return recoveryRunViewSchema.safeParse(result).success;
    case "release.sign": {
      const signed = releaseSignedSchema.safeParse(result);
      return signed.success && signed.data.releaseId === input.releaseId && signed.data.manifestSha256 === input.manifestSha256 && signed.data.safetyReportDigest === input.safetyReportDigest && signed.data.reviewer === input.reviewer;
    }
    case "release.plan":
      return releasePlanViewSchema.safeParse(result).success;
    case "release.publish": {
      const published = releasePublishedSchema.safeParse(result);
      return published.success && published.data.current.releaseId === input.releaseId;
    }
    case "release.status":
      return releaseStatusViewSchema.safeParse(result).success;
    case "release.rollback":
      return releaseRollbackViewSchema.safeParse(result).success;
    case "release.recover":
      return releaseRecoverViewSchema.safeParse(result).success;
    case "access.grant":
      return accessGrantViewSchema.safeParse(result).success;
    // Material and Main-mediated root markers have fixed shapes
    // in `release-actions-contract.ts`; an arbitrary object cannot cross here.
    case "access.read":
      return accessReadResultSchema.safeParse(result).success;
    case "access.revoke":
      return accessRevokeViewSchema.safeParse(result).success;
  }
}
function releaseFailure(requestId, code, blockers, operationId) {
  return {
    protocolVersion: 1,
    requestId,
    ok: false,
    error: {
      code,
      message: releaseErrorMessages[code] ?? code,
      ...{},
      ...{}
    }
  };
}
function createReleaseBridge(invoke) {
  return Object.freeze({ request: async (raw) => {
    const parsed = releaseRequestSchema.safeParse(raw);
    if (!parsed.success) return releaseFailure(correlationId(raw), "INVALID_REQUEST");
    try {
      const response = releaseResponseSchema.safeParse(await invoke(releaseChannel, parsed.data));
      if (!response.success || !matchesReleaseResponse(parsed.data, response.data)) {
        return releaseFailure(parsed.data.requestId, "INVALID_RESPONSE");
      }
      return response.data;
    } catch {
      return releaseFailure(parsed.data.requestId, "INTERNAL_ERROR");
    }
  } });
}
electron.contextBridge.exposeInMainWorld("caseRedactor", createBridge((channel, payload) => electron.ipcRenderer.invoke(channel, payload)));
electron.contextBridge.exposeInMainWorld("caseWorkspace", createWorkspaceBridge((channel, payload) => electron.ipcRenderer.invoke(channel, payload)));
electron.contextBridge.exposeInMainWorld("caseActions", createCaseBridge((channel, payload) => electron.ipcRenderer.invoke(channel, payload)));
electron.contextBridge.exposeInMainWorld("caseRelease", createReleaseBridge((channel, payload) => electron.ipcRenderer.invoke(channel, payload)));
