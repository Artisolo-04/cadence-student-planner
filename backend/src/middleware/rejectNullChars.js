const NUL = "\u0000";
const MESSAGE = "Request body must not contain null characters";

function containsNull(root) {
  const stack = [root];
  while (stack.length > 0) {
    const value = stack.pop();
    if (typeof value === "string") {
      if (value.includes(NUL)) return true;
    } else if (Array.isArray(value)) {
      for (const item of value) stack.push(item);
    } else if (value && typeof value === "object") {
      for (const key of Object.keys(value)) {
        if (key.includes(NUL)) return true;
        stack.push(value[key]);
      }
    }
  }
  return false;
}

function rejectNullChars(req, res, next) {
  if (containsNull(req.body)) {
    return res.status(400).json({ error: MESSAGE });
  }
  next();
}

module.exports = rejectNullChars;
module.exports.containsNull = containsNull;
module.exports.NULL_CHARS_MESSAGE = MESSAGE;
