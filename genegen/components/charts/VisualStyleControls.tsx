'use client';

import { useState } from 'react';
import { Palette, Type } from 'lucide-react';
import {
  CHART_FONT_FAMILY_OPTIONS,
  normalizeHexColor,
  type TextElementStyle,
} from '@/lib/chart-style';
import { cssFontFamily } from './format';

type FontOption = { value: string; label: string };

type VisualStyleControlsProps = {
  idPrefix: string;
  targetLabel: string;
  targetOptions: { value: string; label: string }[];
  selectedTarget: string;
  onTargetChange: (target: string) => void;
  activeStyle: TextElementStyle;
  onStyleChange: (patch: Partial<TextElementStyle>) => void;
  fontFamilyOptions?: readonly FontOption[];
  graphColorLabel?: string;
  graphColor?: string;
  onGraphColorChange?: (color: string) => void;
  secondaryGraphColorLabel?: string;
  secondaryGraphColor?: string;
  onSecondaryGraphColorChange?: (color: string) => void;
  extraControls?: React.ReactNode;
};

/**
 * A colour picker plus a hex text box. The picker always gets a valid colour, and the text box falls
 * back to the last valid colour when it loses focus with an incomplete value.
 */
function ColorField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (color: string) => void;
}) {
  const normalized = normalizeHexColor(value, '');
  const [lastValid, setLastValid] = useState(() => normalized || '#000000');
  if (normalized && normalized !== lastValid) setLastValid(normalized);
  const current = normalized || lastValid;

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-2">
        {label}
      </label>
      <div className="flex items-center gap-3">
        <input
          id={id}
          type="color"
          value={current.toLowerCase()}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-14 shrink-0 cursor-pointer rounded border border-gray-300 bg-white p-1"
        />
        <input
          type="text"
          aria-label={`${label} (hex)`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={(e) => {
            const next = normalizeHexColor(e.target.value, current);
            if (next !== e.target.value) onChange(next);
          }}
          className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono"
          maxLength={7}
        />
      </div>
    </div>
  );
}

export function VisualStyleControls({
  idPrefix,
  targetLabel,
  targetOptions,
  selectedTarget,
  onTargetChange,
  activeStyle,
  onStyleChange,
  graphColorLabel,
  graphColor,
  onGraphColorChange,
  secondaryGraphColorLabel,
  secondaryGraphColor,
  onSecondaryGraphColorChange,
  extraControls,
  fontFamilyOptions = CHART_FONT_FAMILY_OPTIONS,
}: VisualStyleControlsProps) {
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-gray-900 font-semibold">
        <Palette className="h-4 w-4 text-indigo-600" aria-hidden />
        Appearance
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-target`}
          className="block text-sm font-medium text-gray-700 mb-2"
        >
          Select text to edit
        </label>
        <select
          id={`${idPrefix}-target`}
          value={selectedTarget}
          onChange={(e) => onTargetChange(e.target.value)}
          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
        >
          {targetOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-gray-500">
          Choose a part of the {targetLabel}, then set its font and color below.
        </p>
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-font-family`}
          className="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-2"
        >
          <Type className="h-3.5 w-3.5" aria-hidden />
          Font character
        </label>
        <select
          id={`${idPrefix}-font-family`}
          value={activeStyle.fontFamily}
          onChange={(e) => onStyleChange({ fontFamily: e.target.value })}
          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
          style={{ fontFamily: cssFontFamily(activeStyle.fontFamily) }}
        >
          {fontFamilyOptions.map((font) => (
            <option key={font.value} value={font.value} style={{ fontFamily: cssFontFamily(font.value) }}>
              {font.label}
            </option>
          ))}
        </select>
        <p
          className="mt-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm"
          style={{
            fontFamily: cssFontFamily(activeStyle.fontFamily),
            fontSize: activeStyle.fontSize,
            color: normalizeHexColor(activeStyle.fontColor),
          }}
        >
          Preview — Aa Bb 123
        </p>
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-font-size`}
          className="block text-sm font-medium text-gray-700 mb-2"
        >
          Font size
        </label>
        <div className="flex items-center gap-3">
          <input
            id={`${idPrefix}-font-size`}
            type="range"
            min={8}
            max={24}
            value={activeStyle.fontSize}
            onChange={(e) => onStyleChange({ fontSize: Number(e.target.value) })}
            className="flex-1 accent-indigo-600"
          />
          <span className="w-8 text-sm font-medium text-gray-900 tabular-nums">
            {activeStyle.fontSize}
          </span>
        </div>
      </div>

      <ColorField
        id={`${idPrefix}-font-color`}
        label="Font color"
        value={activeStyle.fontColor}
        onChange={(fontColor) => onStyleChange({ fontColor })}
      />

      {graphColorLabel && graphColor !== undefined && onGraphColorChange ? (
        <ColorField
          id={`${idPrefix}-graph-color`}
          label={graphColorLabel}
          value={graphColor}
          onChange={onGraphColorChange}
        />
      ) : null}

      {secondaryGraphColorLabel &&
      secondaryGraphColor !== undefined &&
      onSecondaryGraphColorChange ? (
        <ColorField
          id={`${idPrefix}-graph-color-2`}
          label={secondaryGraphColorLabel}
          value={secondaryGraphColor}
          onChange={onSecondaryGraphColorChange}
        />
      ) : null}

      {extraControls}
    </div>
  );
}
