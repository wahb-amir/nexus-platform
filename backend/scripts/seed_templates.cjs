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

const DEFAULT_TEMPLATES_PATH = path.join(__dirname, "email_templates.json");

function validateTemplate(tpl, index) {
  if (!tpl || typeof tpl !== "object") {
    throw new Error(`Template at index ${index} must be an object.`);
  }
  if (!tpl.name || typeof tpl.name !== "string") {
    throw new Error(
      `Template at index ${index} is missing a valid "name" (text).`,
    );
  }
  if (!tpl.subject || typeof tpl.subject !== "string") {
    throw new Error(
      `Template "${tpl.name}" is missing a valid "subject" (varchar(255)).`,
    );
  }
  if (tpl.subject.length > 255) {
    throw new Error(
      `Template "${tpl.name}" subject exceeds 255 characters (${tpl.subject.length}).`,
    );
  }
  const version = tpl.version !== undefined ? Number(tpl.version) : 1;
  if (!Number.isInteger(version) || version < 1) {
    throw new Error(
      `Template "${tpl.name}" has invalid "version": ${tpl.version}`,
    );
  }
  return {
    name: tpl.name.trim(),
    version,
    subject: tpl.subject,
    html_content: tpl.html_content ?? null,
    text_content: tpl.text_content ?? null,
    is_active: tpl.is_active !== undefined ? Boolean(tpl.is_active) : true,
    description: tpl.description ?? null,
  };
}

async function seedTemplates() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("Error: DATABASE_URL environment variable is not set.");
    process.exit(1);
  }

  const filePath = process.argv[2]
    ? path.resolve(process.cwd(), process.argv[2])
    : DEFAULT_TEMPLATES_PATH;

  if (!fs.existsSync(filePath)) {
    console.error(`Error: Templates JSON file not found at ${filePath}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(filePath, "utf8");
  const parsed = JSON.parse(raw);

  if (!Array.isArray(parsed)) {
    console.error("Error: Templates JSON must contain a top-level array.");
    process.exit(1);
  }

  const templates = parsed.map(validateTemplate);
  const client = new Client({ connectionString: databaseUrl });

  let inserted = 0;
  let skipped = 0;

  try {
    await client.connect();
    await client.query("BEGIN");

    const checkSql = `
      SELECT id
      FROM public.email_templates
      WHERE name = $1 AND version = $2
      LIMIT 1;
    `;

    const insertSql = `
      INSERT INTO public.email_templates (
        name,
        version,
        subject,
        html_content,
        text_content,
        is_active,
        description
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id, name, version;
    `;

    for (const tpl of templates) {
      const existing = await client.query(checkSql, [tpl.name, tpl.version]);

      if (existing.rowCount > 0) {
        console.log(
          `[SKIP] "${tpl.name}" (v${tpl.version}) already exists (id: ${existing.rows[0].id}).`,
        );
        skipped++;
        continue;
      }

      const res = await client.query(insertSql, [
        tpl.name,
        tpl.version,
        tpl.subject,
        tpl.html_content,
        tpl.text_content,
        tpl.is_active,
        tpl.description,
      ]);

      const row = res.rows[0];
      console.log(
        `[INSERTED] "${row.name}" (v${row.version}) -> id: ${row.id}`,
      );
      inserted++;
    }

    await client.query("COMMIT");
    console.log(
      `\nDone. Inserted: ${inserted}, Skipped: ${skipped}, Total: ${templates.length}`,
    );
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Failed to seed email templates:", err.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

seedTemplates();
