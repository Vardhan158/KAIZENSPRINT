class Logger {
  static redact(arg) {
    if (typeof arg === "string") {
      return arg.replace(
        /(password|token|secret|authorization|apikey|pass|credential)=([^&\s]+)/gi,
        "$1=[REDACTED]",
      );
    }
    if (arg && typeof arg === "object") {
      const clone = Array.isArray(arg) ? [] : {};
      for (const key of Object.keys(arg)) {
        if (
          /password|token|secret|authorization|apikey|pass|credential/i.test(
            key,
          )
        ) {
          clone[key] = "[REDACTED]";
        } else {
          clone[key] = Logger.redact(arg[key]);
        }
      }
      return clone;
    }
    return arg;
  }

  static info(message, ...args) {
    console.log(`[INFO] ${Logger.redact(message)}`, ...args.map(Logger.redact));
  }

  static warn(message, ...args) {
    console.warn(
      `[WARN] ${Logger.redact(message)}`,
      ...args.map(Logger.redact),
    );
  }

  static error(message, ...args) {
    console.error(
      `[ERROR] ${Logger.redact(message)}`,
      ...args.map(Logger.redact),
    );
  }
}

module.exports = Logger;
