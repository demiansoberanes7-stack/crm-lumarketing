import { SpreadsheetEditor } from "@/components/spreadsheets/spreadsheet-editor";

export const dynamic = "force-dynamic";

export default async function SpreadsheetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SpreadsheetEditor key={id} id={id} />;
}
