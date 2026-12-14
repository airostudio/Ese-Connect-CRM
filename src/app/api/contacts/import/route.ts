import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { supabase, db } from "@/lib/supabase";

const str = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined),
    z.string().max(max).optional()
  );

const importSchema = z.object({
  contacts: z
    .array(
      z.object({
        firstName: z.string().trim().max(100),
        lastName: z.string().trim().max(100).default(""),
        email: str(255),
        phone: str(50),
        title: str(150),
        company: str(200),
        address: str(300),
        status: z.enum(["lead", "prospect", "customer", "churned"]).optional(),
      })
    )
    .min(1)
    .max(1000),
});

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = importSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
    }

    // Drop duplicates inside the file, then against contacts already in the CRM.
    const seen = new Set<string>();
    let duplicates = 0;
    const unique = parsed.data.contacts.filter((c) => {
      if (!c.email) return true;
      const key = c.email.toLowerCase();
      if (seen.has(key)) {
        duplicates++;
        return false;
      }
      seen.add(key);
      return true;
    });

    const emails = [...seen];
    const existing = new Set<string>();
    if (emails.length > 0) {
      const { data, error } = await supabase.from("contacts").select("email").in("email", emails);
      if (error) throw error;
      (data ?? []).forEach((r: { email: string | null }) => {
        if (r.email) existing.add(r.email.toLowerCase());
      });
    }

    const toInsert = unique.filter((c) => {
      if (c.email && existing.has(c.email.toLowerCase())) {
        duplicates++;
        return false;
      }
      return true;
    });

    if (toInsert.length > 0) {
      const { error } = await db.from("contacts").insert(
        toInsert.map((c) => ({
          first_name: c.firstName,
          last_name: c.lastName,
          email: c.email ? c.email.toLowerCase() : null,
          phone: c.phone ?? null,
          title: c.title ?? null,
          company: c.company ?? null,
          address: c.address ?? null,
          status: c.status ?? "lead",
          lead_score: 0,
          tags: "[]",
          owner_id: session.user?.id ?? null,
        }))
      );
      if (error) throw error;
    }

    return NextResponse.json({ imported: toInsert.length, duplicates });
  } catch (error) {
    console.error("Import contacts error:", error);
    return NextResponse.json({ error: "Import failed" }, { status: 500 });
  }
}
