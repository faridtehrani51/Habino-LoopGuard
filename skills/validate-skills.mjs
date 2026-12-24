#!/usr/bin/env node
/**
 * Habino LoopGuard — Marketplace Skill Pack Validator.
 * Verifies every subfolder under skills/ has a valid SKILL.md with YAML frontmatter
 * (name matching folder name + clear description), zero confidential leaks, and clean structure.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SECRET_PATTERN =
  /\b(?:sk_live_|sk_test_|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.)|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/;
const LOCAL_PATH_PATTERN = /(?:\/Users\/[A-Za-z0-9._-]+|\/home\/[A-Za-z0-9._-]+|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+)/;

const entries = fs
  .readdirSync(__dirname, { withFileTypes: true })
  .filter((entry) => entry.isDirectory());

const errors = [];
const validated = [];

for (const entry of entries) {
  const folderName = entry.name;
  const skillPath = path.join(__dirname, folderName, 'SKILL.md');
  if (!fs.existsSync(skillPath)) {
    errors.push(`${folderName}: missing SKILL.md`);
    continue;
  }

  const content = fs.readFileSync(skillPath, 'utf8');
  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!fmMatch) {
    errors.push(`${folderName}: missing or malformed YAML frontmatter`);
    continue;
  }

  const [, frontmatter, body] = fmMatch;
  const nameMatch = frontmatter.match(/^name:\s*(.+)$/m);
  const descMatch = frontmatter.match(/^description:\s*(.+)$/m);

  const skillName = nameMatch ? nameMatch[1].trim() : '';
  const description = descMatch ? descMatch[1].trim() : '';

  if (skillName !== folderName) {
    errors.push(`${folderName}: frontmatter name "${skillName}" must match folder name "${folderName}"`);
  }
  if (!/^[a-z0-9-]+$/.test(skillName)) {
    errors.push(`${folderName}: skill name must use lowercase letters, digits, and hyphens only`);
  }
  if (description.length < 40) {
    errors.push(`${folderName}: description is too short for marketplace/agent triggering (${description.length} chars)`);
  }
  if (body.trim().length < 200) {
    errors.push(`${folderName}: SKILL.md body is unexpectedly short`);
  }
  if (SECRET_PATTERN.test(content)) {
    errors.push(`${folderName}: potential secret token detected in SKILL.md`);
  }
  if (LOCAL_PATH_PATTERN.test(content)) {
    errors.push(`${folderName}: potential local user path detected in SKILL.md`);
  }

  validated.push({ name: skillName, descriptionLength: description.length, bytes: Buffer.byteLength(content, 'utf8') });
}

if (validated.length === 0) {
  errors.push('No skill folders found.');
}

if (errors.length > 0) {
  console.error(JSON.stringify({ ok: false, errors }, null, 2));
  process.exit(1);
}

console.log(JSON.stringify({ ok: true, count: validated.length, skills: validated }, null, 2));
