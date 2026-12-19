// Verbatim from web-design-architect/gpu-motion-budget (R-MOTION-09, R-BAN-08).
import stylelint from "stylelint";

const {
  createPlugin,
  utils: { report, ruleMessages, validateOptions },
} = stylelint;

const ruleName = "studio/keyframes-gpu-only";
const messages = ruleMessages(ruleName, {
  rejected: (prop) => `@keyframes may animate only transform, opacity, clip-path or registered colour tokens; found "${prop}" (R-MOTION-09, R-BAN-08)`,
});
const ALLOWED = new Set([
  "transform", "translate", "scale", "rotate", "opacity", "clip-path", "offset-distance",
  "--color-canvas", "--color-surface-1", "--color-surface-2", "--color-ink", "--accent", "--accent-ink",
]);

/** @type {import("stylelint").Rule} */
const rule = (primary, secondary = {}) => (root, result) => {
  if (!validateOptions(result, ruleName, { actual: primary })) return;
  const allowFilter = secondary.allowFilter !== false;
  root.walkAtRules(/^(-webkit-)?keyframes$/i, (atRule) => {
    atRule.walkDecls((decl) => {
      const prop = decl.prop.toLowerCase();
      if (ALLOWED.has(prop) || (allowFilter && prop === "filter")) return;
      report({ ruleName, result, node: decl, message: messages.rejected(decl.prop) });
    });
  });
};
rule.ruleName = ruleName;
rule.messages = messages;

export default createPlugin(ruleName, rule);
