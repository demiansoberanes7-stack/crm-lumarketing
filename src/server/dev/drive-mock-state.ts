/**
 * Estado del Google Drive y Sheets de mentira para el self-test de respaldos.
 * Solo conoce lo que el CRM creó, igual que el permiso `drive.file` de verdad.
 */
export type MockDriveFile = {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  content: Uint8Array;
};

type DriveMockState = {
  files: Map<string, MockDriveFile>;
  uploads: Map<string, Omit<MockDriveFile, "content"> & { chunks: Uint8Array[] }>;
  rows: unknown[][];
  tabs: string[];
  /** Simula que la persona retiró el permiso desde su cuenta de Google. */
  revoked: boolean;
  nextId: number;
};

const globalForMock = globalThis as unknown as { __driveMock?: DriveMockState };

export function driveMockState(): DriveMockState {
  globalForMock.__driveMock ??= {
    files: new Map(), uploads: new Map(), rows: [], tabs: ["Hoja 1"], revoked: false, nextId: 1,
  };
  return globalForMock.__driveMock;
}
