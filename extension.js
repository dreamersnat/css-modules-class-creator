// extension.js
const vscode = require("vscode");
const path = require("path");
const fs = require("fs").promises;

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  console.log("CSS Modules Class Creator is now active!");

  // Register definition provider
  const definitionProvider = new CSSModulesDefinitionProvider();

  const languages = [
    "javascript",
    "javascriptreact",
    "typescript",
    "typescriptreact",
  ];
  languages.forEach((language) => {
    context.subscriptions.push(
      vscode.languages.registerDefinitionProvider(language, definitionProvider)
    );
  });

  // Register hover provider
  const hoverProvider = new CSSModulesHoverProvider();
  languages.forEach((language) => {
    context.subscriptions.push(
      vscode.languages.registerHoverProvider(language, hoverProvider)
    );
  });
}

class CSSModulesHoverProvider {
  async provideHover(document, position, token) {
    const classInfo = this.getClassNameAtPosition(document, position);
    if (!classInfo) return null;

    const { className, cssModulePath } = classInfo;

    try {
      const classExists = await this.checkClassExists(cssModulePath, className);
      if (!classExists) {
        const markdown = new vscode.MarkdownString(
          `**CSS Class Not Found**: \`${className}\`\n\n` +
            `Class does not exist in \`${path.basename(cssModulePath)}\`\n\n` +
            `Press **Ctrl** to create it automatically.`
        );
        markdown.isTrusted = true;
        return new vscode.Hover(markdown);
      }
    } catch (error) {
      // Ignore errors
    }

    return null;
  }

  getClassNameAtPosition(document, position) {
    const line = document.lineAt(position.line);
    const text = line.text;

    // Look for patterns like styles.className only
    const dotNotationMatches = [...text.matchAll(/styles\.(\w+)/g)];

    for (const match of dotNotationMatches) {
      const className = match[1];
      const startPos = match.index;
      const endPos = startPos + match[0].length;

      // STRICT: Only return if cursor is positioned within the styles.className text
      if (position.character >= startPos && position.character <= endPos) {
        const cssModulePath = this.findCSSModulePath(document.uri.fsPath);
        if (cssModulePath) {
          return { className, cssModulePath };
        }
      }
    }

    return null;
  }

  findCSSModulePath(jsFilePath) {
    const dir = path.dirname(jsFilePath);
    const baseName = path.basename(jsFilePath, path.extname(jsFilePath));

    const possibleExtensions = [
      ".module.css",
      ".module.scss",
      ".module.sass",
      ".module.less",
    ];

    for (const ext of possibleExtensions) {
      const cssPath = path.join(dir, baseName + ext);
      try {
        require("fs").accessSync(cssPath);
        return cssPath;
      } catch (e) {
        // File doesn't exist, continue
      }
    }

    return null;
  }

  async checkClassExists(cssFilePath, className) {
    try {
      const content = await fs.readFile(cssFilePath, "utf8");
      const classRegex = new RegExp(`\\.${className}\\s*\\{`, "g");
      return classRegex.test(content);
    } catch (error) {
      return false;
    }
  }
}

class CSSModulesDefinitionProvider {
  async provideDefinition(document, position, token) {
    const classInfo = this.getClassNameAtPosition(document, position);
    if (!classInfo) return undefined;

    const { className, cssModulePath } = classInfo;

    try {
      const classExists = await this.checkClassExists(cssModulePath, className);

      if (classExists) {
        // Class exists, return undefined to let other extension handle it
        return undefined;
      }

      // Class doesn't exist, create it
      await this.createClassDefinition(cssModulePath, className);

      // Return the location of the newly created class (inside the brackets)
      const newLocation = await this.findNewClassLocation(
        cssModulePath,
        className
      );
      return newLocation;
    } catch (error) {
      vscode.window.showErrorMessage(`Error: ${error.message}`);
      return undefined;
    }
  }

  getClassNameAtPosition(document, position) {
    const line = document.lineAt(position.line);
    const text = line.text;

    // Look for patterns like styles.className only
    const dotNotationMatches = [...text.matchAll(/styles\.(\w+)/g)];

    for (const match of dotNotationMatches) {
      const className = match[1];
      const startPos = match.index;
      const endPos = startPos + match[0].length;

      // STRICT: Only return if cursor is positioned within the styles.className text
      if (position.character >= startPos && position.character <= endPos) {
        const cssModulePath = this.findCSSModulePath(document.uri.fsPath);
        if (cssModulePath) {
          return { className, cssModulePath };
        }
      }
    }

    return null;
  }

  findCSSModulePath(jsFilePath) {
    const dir = path.dirname(jsFilePath);
    const baseName = path.basename(jsFilePath, path.extname(jsFilePath));

    const possibleExtensions = [
      ".module.css",
      ".module.scss",
      ".module.sass",
      ".module.less",
    ];

    for (const ext of possibleExtensions) {
      const cssPath = path.join(dir, baseName + ext);
      try {
        require("fs").accessSync(cssPath);
        return cssPath;
      } catch (e) {
        // File doesn't exist, continue
      }
    }

    return null;
  }

  async checkClassExists(cssFilePath, className) {
    try {
      const content = await fs.readFile(cssFilePath, "utf8");
      const classRegex = new RegExp(`\\.${className}\\s*\\{`, "g");
      return classRegex.test(content);
    } catch (error) {
      return false;
    }
  }

  async findNewClassLocation(cssFilePath, className) {
    try {
      const content = await fs.readFile(cssFilePath, "utf8");
      const lines = content.split("\n");

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line.startsWith(`.${className}`) && line.includes("{")) {
          // Return location inside the brackets (next line, indented)
          return new vscode.Location(
            vscode.Uri.file(cssFilePath),
            new vscode.Position(i + 1, 2)
          );
        }
      }

      // Fallback
      return new vscode.Location(
        vscode.Uri.file(cssFilePath),
        new vscode.Position(0, 0)
      );
    } catch (error) {
      return null;
    }
  }

  async createClassDefinition(cssFilePath, className) {
    try {
      const content = await fs.readFile(cssFilePath, "utf8");
      const lines = content.split("\n");

      // Find best insertion point
      const insertionPoint = this.findBestInsertionPoint(lines, className);

      const newClassDefinition = ["", `.${className} {`, "  ", "}", ""];

      // Insert the new class definition
      lines.splice(insertionPoint.line, 0, ...newClassDefinition);

      // Write back to file
      const newContent = lines.join("\n");
      await fs.writeFile(cssFilePath, newContent, "utf8");

      // Show success message
      vscode.window.showInformationMessage(`Created CSS class: .${className}`);
    } catch (error) {
      throw new Error(`Failed to create CSS class: ${error.message}`);
    }
  }

  findBestInsertionPoint(lines, className) {
    const classes = [];

    // Find all existing class definitions
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      const match = line.match(/^\.(\w+)/);
      if (match) {
        classes.push({
          name: match[1],
          line: i,
        });
      }
    }

    if (classes.length === 0) {
      // No classes exist, add at the end
      return { line: lines.length };
    }

    // Sort classes alphabetically to find the best insertion point
    const sortedClasses = [...classes, { name: className, line: -1 }].sort(
      (a, b) => a.name.localeCompare(b.name)
    );

    const targetIndex = sortedClasses.findIndex((c) => c.name === className);

    if (targetIndex === 0) {
      // Insert at the beginning
      return { line: 0 };
    } else if (targetIndex === sortedClasses.length - 1) {
      // Insert at the end
      return { line: lines.length };
    } else {
      // Insert between existing classes
      const nextClass = sortedClasses[targetIndex + 1];
      return { line: nextClass.line };
    }
  }
}

function deactivate() {}

module.exports = {
  activate,
  deactivate,
};
