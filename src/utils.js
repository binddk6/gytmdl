import chalk from "chalk";
import inquirer from "inquirer";
import fs from "fs";
import path from "path";

export function colorText(text, colorFn) {
  return colorFn(text);
}

export async function promptPath(isFile, initialPath) {
  let current = path.resolve(initialPath);
  // Keep prompting until the path meets the criteria (exists and file/dir matches expectation)
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const exists = fs.existsSync(current);
    const statOk =
      exists &&
      (isFile
        ? fs.lstatSync(current).isFile()
        : fs.lstatSync(current).isDirectory());
    if (exists && statOk) {
      return current;
    }
    const { newPath } = await inquirer.prompt([
      {
        type: "input",
        name: "newPath",
        message: `${chalk.red(
          `${current} is invalid.`
        )} Please move it to that location, type the path or drag and drop it here. Then, press enter to continue`,
        default: current,
      },
    ]);
    current = path.resolve(newPath.replace(/"/g, ""));
  }
}
