import React, { useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface SettingsViewProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onResetDemo: () => void;
  onSaveSettings: (agencyName: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  theme,
  onToggleTheme,
  onResetDemo,
  onSaveSettings,
}) => {
  const [agencyName, setAgencyName] = useState('LUMARK PROPIEDADES');
  const [officeCity, setOfficeCity] = useState('Tijuana, Baja California');
  const [currency] = useState('MXN — Peso Mexicano');

  return (
    <div className="max-w-3xl space-y-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSaveSettings(agencyName);
        }}
        className="ui-panel space-y-4 p-4 sm:p-5"
      >
        <div>
          <h2 className="text-base font-bold text-foreground">
            Configuración general de la inmobiliaria
          </h2>
          <p className="mt-1 text-xs text-text-3">
            Parámetros generales del espacio de trabajo administrado por ZORRO TECH.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-text-2">
              Nombre comercial
            </span>
            <input
              value={agencyName}
              onChange={(e) => setAgencyName(e.target.value)}
              className="ui-control text-xs"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-text-2">
              Sede principal
            </span>
            <input
              value={officeCity}
              onChange={(e) => setOfficeCity(e.target.value)}
              className="ui-control text-xs"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-text-2">
              Moneda predeterminada
            </span>
            <input
              disabled
              value={currency}
              className="ui-control cursor-not-allowed bg-subtle text-xs text-text-3 disabled:opacity-100"
            />
          </label>
          <div className="flex items-end">
            <Button
              type="button"
              variant="outline"
              onClick={onToggleTheme}
              className="w-full text-xs"
            >
              Tema actual: {theme === 'dark' ? 'Modo oscuro' : 'Modo claro'} (cambiar)
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={onResetDemo}
            className="w-full sm:w-auto"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Restaurar datos de demostración</span>
          </Button>

          <Button type="submit" className="w-full sm:w-auto">
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Guardar configuración</span>
          </Button>
        </div>
      </form>
    </div>
  );
};
