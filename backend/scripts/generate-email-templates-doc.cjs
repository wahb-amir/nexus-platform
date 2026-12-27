const fs = require("fs");
const path = require("path");
const { Client } = require("pg");

const envFile = path.join(__dirname, "..", ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = line.match(
      /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/,
    );
    if (!match || process.env[match[1]] !== undefined) continue;

    let value = match[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    process.env[match[1]] = value;
  }
} else {
  console.error(`Error: Environment file not found at ${envFile}`);
  process.exit(1);
}

function extractVariables(...sources) {
  const vars = new Set();
  const regex = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

  for (const src of sources) {
    if (!src) continue;
    for (const match of src.matchAll(regex)) {
      vars.add(match[1]);
    }
  }

  return [...vars].sort();
}

function generateMarkdown(rows) {
  const lines = [
    "# Email Templates Reference",
    "",
    `> Generated on ${new Date().toISOString()} — ${rows.length} template version(s) found.`,
    "",
    "## Quick Index",
    "",
    "| Name | Version | Status | Variables |",
    "| :--- | :---: | :---: | :--- |",
  ];

  // Index table
  for (const row of rows) {
    const vars = extractVariables(
      row.subject,
      row.html_content,
      row.text_content,
    );
    const status = row.is_active ? "Active" : "Inactive";
    const varList =
      vars.length > 0 ? vars.map((v) => `\`${v}\``).join(", ") : "_None_";
    lines.push(
      `| \`${row.name}\` | v${row.version} | ${status} | ${varList} |`,
    );
  }

  lines.push("", "---", "");

  // Detailed sections grouped by template name
  const grouped = new Map();
  for (const row of rows) {
    const list = grouped.get(row.name) ?? [];
    list.push(row);
    grouped.set(row.name, list);
  }

  for (const [name, versions] of grouped.entries()) {
    lines.push(`## \`${name}\``, "");

    for (const row of versions) {
      const vars = extractVariables(
        row.subject,
        row.html_content,
        row.text_content,
      );
      const statusBadge = row.is_active ? "Active" : "Inactive";

      lines.push(`### Version ${row.version} (${statusBadge})`, "");
      lines.push(`- **Template ID:** \`${row.id}\``);
      lines.push(
        `- **Subject:** ${row.subject ? `\`${row.subject}\`` : "_None_"}`,
      );
      lines.push(
        `- **Variables (${vars.length}):** ${
          vars.length > 0 ? vars.map((v) => `\`${v}\``).join(", ") : "_None_"
        }`,
      );
      lines.push("");

      if (vars.length > 0) {
        const examplePayload = Object.fromEntries(
          vars.map((v) => [v, `<${v}>`]),
        );
        lines.push("**Example payload:**", "", "```json");
        lines.push(JSON.stringify(examplePayload, null, 2));
        lines.push("```", "");
      }
    }
  }

  return lines.join("\n");
}

async function main() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
  });

  await client.connect();

  try {
    // Adjust column names (html_content / text_content / is_active) if yours differ
    const { rows } = await client.query(`
      SELECT id, name, version, is_active, subject, html_content, text_content
      FROM email_templates
      ORDER BY name ASC, version DESC
    `);

    const markdown = generateMarkdown(rows);
    const outputPath = path.resolve(process.cwd(), "EMAIL_TEMPLATES.md");
    fs.writeFileSync(outputPath, markdown, "utf-8");

    console.log(`Saved ${rows.length} template version(s) to ${outputPath}`);
  } finally {
    await client.end();
  }
}
main().catch((err) => {
  console.error("Failed to generate email templates doc:", err);
  process.exit(1);
});
