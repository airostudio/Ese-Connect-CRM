export type ContactField =
  | "firstName"
  | "lastName"
  | "fullName"
  | "email"
  | "phone"
  | "title"
  | "company"
  | "address"
  | "status";

export const contactFieldLabels: Record<ContactField, string> = {
  firstName: "First name",
  lastName: "Last name",
  fullName: "Full name (split into first/last)",
  email: "Email",
  phone: "Phone",
  title: "Job title",
  company: "Company",
  address: "Address",
  status: "Status",
};

// Minimal RFC 4180 parser: quoted fields, escaped quotes, newlines inside quotes, BOM.
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

// Aliases cover Google Contacts, Outlook, Apple, HubSpot, Salesforce and generic exports.
const aliases: Record<ContactField, string[]> = {
  firstName: ["firstname", "givenname", "first", "fname"],
  lastName: ["lastname", "familyname", "surname", "last", "lname"],
  fullName: ["name", "fullname", "displayname", "contactname"],
  email: [
    "email", "emailaddress", "email1value", "email1", "emailvalue", "primaryemail",
    "workemail", "eâmail", "email2value",
  ],
  phone: [
    "phone", "phonenumber", "phone1value", "mobile", "mobilephone", "cell", "telephone",
    "primaryphone", "businessphone", "homephone", "phone2value",
  ],
  title: ["jobtitle", "title", "organizationtitle", "organization1title", "position", "role"],
  company: [
    "company", "companyname", "organization", "organizationname", "organization1name",
    "employer", "account", "accountname",
  ],
  address: [
    "address", "address1formatted", "address1street", "street", "streetaddress", "location",
    "homeaddress", "businessaddress",
  ],
  status: ["status", "leadstatus", "stage", "lifecyclestage"],
};

export function detectMapping(headers: string[]): Record<number, ContactField | ""> {
  const mapping: Record<number, ContactField | ""> = {};
  const used = new Set<ContactField>();
  const normalized = headers.map(norm);

  // Exact alias match, in alias priority order so "E-mail 1 - Value" beats "E-mail 2 - Value".
  (Object.keys(aliases) as ContactField[]).forEach((field) => {
    for (const alias of aliases[field]) {
      const idx = normalized.findIndex((h, i) => h === alias && mapping[i] === undefined);
      if (idx !== -1) {
        mapping[idx] = field;
        used.add(field);
        break;
      }
    }
  });

  // Prefer first/last over full name when both exist.
  if (used.has("firstName") && used.has("fullName")) {
    const idx = Object.entries(mapping).find(([, f]) => f === "fullName")?.[0];
    if (idx !== undefined) mapping[Number(idx)] = "";
  }

  headers.forEach((_, i) => {
    if (mapping[i] === undefined) mapping[i] = "";
  });
  return mapping;
}

export interface ParsedContact {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  title?: string;
  company?: string;
  address?: string;
  status?: string;
}

const VALID_STATUS = ["lead", "prospect", "customer", "churned"];

// Google exports multiple values in one cell separated by " ::: ".
const firstValue = (v: string) => v.split(":::")[0].trim();

export function rowsToContacts(
  rows: string[][],
  mapping: Record<number, ContactField | "">
): ParsedContact[] {
  const out: ParsedContact[] = [];
  for (const row of rows) {
    const rec: Partial<Record<ContactField, string>> = {};
    Object.entries(mapping).forEach(([idx, field]) => {
      if (!field) return;
      const value = firstValue(row[Number(idx)] ?? "");
      if (value && !rec[field]) rec[field] = value;
    });

    let firstName = rec.firstName ?? "";
    let lastName = rec.lastName ?? "";
    if (!firstName && !lastName && rec.fullName) {
      const parts = rec.fullName.trim().split(/\s+/);
      firstName = parts[0] ?? "";
      lastName = parts.slice(1).join(" ");
    }
    if (!firstName && !lastName && rec.email) {
      firstName = rec.email.split("@")[0];
    }
    if (!firstName && !lastName) continue;

    const status = rec.status?.toLowerCase();
    out.push({
      firstName,
      lastName,
      email: rec.email?.toLowerCase(),
      phone: rec.phone,
      title: rec.title,
      company: rec.company,
      address: rec.address,
      status: status && VALID_STATUS.includes(status) ? status : undefined,
    });
  }
  return out;
}
