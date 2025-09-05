import chalk from "chalk";

const LEVELS = {
  DEBUG: { order: 10, color: chalk.dim },
  INFO: { order: 20, color: chalk.green },
  WARNING: { order: 30, color: chalk.yellow },
  ERROR: { order: 40, color: chalk.red },
  CRITICAL: { order: 50, color: chalk.redBright.bold },
};

/**
 * Simple colorised logger inspired by Python's logging module.
 * Usage: logger.info("message");
 */
export class Logger {
  constructor(name = "gytmdl-js", level = "INFO") {
    this.name = name;
    this.setLevel(level);
  }

  setLevel(level) {
    this.level = level;
    this.levelOrder = LEVELS[level]?.order ?? LEVELS.INFO.order;
  }

  _log(level, message, error) {
    if (LEVELS[level].order < this.levelOrder) return;
    const time = new Date().toLocaleTimeString();
    const prefix = LEVELS[level].color(`[${level.padEnd(8)} ${time}]`);
    if (error) {
      console.error(prefix, message, "\n", error);
    } else {
      console.log(prefix, message);
    }
  }

  debug(msg) {
    this._log("DEBUG", msg);
  }
  info(msg) {
    this._log("INFO", msg);
  }
  warning(msg) {
    this._log("WARNING", msg);
  }
  error(msg, err) {
    this._log("ERROR", msg, err);
  }
  critical(msg, err) {
    this._log("CRITICAL", msg, err);
  }
}

export const logger = new Logger();
