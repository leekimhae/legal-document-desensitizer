import { c as clientExports, j as jsxRuntimeExports, A as AppErrorBoundary, r as reactExports } from "./styles-BGin9uzb.js";
function SyntheticFailure() {
  throw new Error("SYNTHETIC_PRIVATE_PATH");
}
function Fixture() {
  const [fail, setFail] = reactExports.useState(false);
  return fail ? /* @__PURE__ */ jsxRuntimeExports.jsx(SyntheticFailure, {}) : /* @__PURE__ */ jsxRuntimeExports.jsx("button", { "data-action": "crash", onClick: () => setFail(true), children: "Boundary fixture ready" });
}
clientExports.createRoot(document.getElementById("root"), { onCaughtError: () => void 0 }).render(/* @__PURE__ */ jsxRuntimeExports.jsx(AppErrorBoundary, { children: /* @__PURE__ */ jsxRuntimeExports.jsx(Fixture, {}) }));
