import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

export type StorageRow = {
  id: string; name: string; files: number; bytes: number; derivedFiles: number; derivedBytes: number;
  savedBytes: number; duplicates: number; duplicateBytes: number; orphans: number; orphanBytes: number; errors: number;
};
export type StorageReport = {
  indexedAt: string | null;
  organizations: StorageRow[];
  categories: { category: string; files: number; bytes: number }[];
  transfers: { kind: string; requests: number; bytes: number }[];
  uploads: number;
  days: number;
};

/** Consumo de toda la instancia. Solo para quien la opera: cruza negocios, sin nombres de archivos. */
export async function storageReport(days = 30): Promise<StorageReport> {
  const db = getDb();
  const [organizations, categories, transfers, [totals]] = await Promise.all([
    db.execute(sql`
      with copies as (
        select organization_id, sha256, max(bytes) as bytes, count(*) as paths, count(distinct inode) as blocks
        from stored_file where sha256 is not null and bytes > 0 group by 1, 2 having count(*) > 1
      ), dup as (
        select organization_id, sum(blocks - 1)::int as duplicates, sum((blocks - 1) * bytes)::bigint as duplicate_bytes, sum((paths - blocks) * bytes)::bigint as saved
        from copies group by 1
      )
      select o.id, o.name, count(f.storage_path)::int as files, coalesce(sum(f.bytes), 0)::bigint as bytes,
        count(*) filter (where f.derived_bytes > 0)::int as "derivedFiles", coalesce(sum(f.derived_bytes), 0)::bigint as "derivedBytes",
        coalesce(max(d.saved), 0)::bigint as "savedBytes", coalesce(max(d.duplicates), 0)::int as duplicates, coalesce(max(d.duplicate_bytes), 0)::bigint as "duplicateBytes",
        count(*) filter (where not f.referenced)::int as orphans, coalesce(sum(f.bytes) filter (where not f.referenced), 0)::bigint as "orphanBytes",
        count(*) filter (where f.status = 'error')::int as errors
      from organization o left join stored_file f on f.organization_id = o.id left join dup d on d.organization_id = o.id
      group by o.id, o.name order by bytes desc, o.name`),
    db.execute(sql`select category, count(*)::int as files, sum(bytes)::bigint as bytes from stored_file group by 1 order by 3 desc`),
    db.execute(sql`select kind, sum(requests)::int as requests, sum(bytes)::bigint as bytes from file_transfer_daily where day > current_date - ${days}::int group by 1`),
    db.execute(sql`select max(indexed_at)::text as at, count(*) filter (where uploaded_at > now() at time zone 'UTC' - make_interval(days => ${days}))::int as uploads from stored_file`),
  ]);
  const at = (totals as { at: string | null }).at;
  return {
    indexedAt: at ? new Date(`${at.replace(" ", "T")}Z`).toISOString() : null,
    organizations: [...organizations] as unknown as StorageRow[],
    categories: [...categories] as unknown as StorageReport["categories"],
    transfers: [...transfers] as unknown as StorageReport["transfers"],
    uploads: (totals as { uploads: number }).uploads,
    days,
  };
}
