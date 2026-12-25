import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FieldsetModule } from 'primeng/fieldset';
import { SelectButtonModule } from 'primeng/selectbutton';
import { EnvExport } from '../../../export/env-export/env-export';
import { NO_ADJUSTMENT } from '../../../palette/adjust';
import { MODES, type Mode } from '../../../palette/mode';
import { STOPS } from '../../../palette/ramp';
import { SLOTS } from '../../../palette/terminal-palette';
import { PrimeNgPreview } from '../../../preview/primeng-preview/primeng-preview';
import type { PreviewPalette } from '../../../preview/primeng-preview/preview-theme';
import { TerminalPreview } from '../../../preview/terminal-preview/terminal-preview';
import { TokenPreview } from '../../../preview/token-preview/token-preview';
import { AdjustmentControls } from '../../../ui/adjustment-controls/adjustment-controls';
import { Swatch } from '../../../ui/swatch/swatch';
import { AccentStore, registerAccentEditor } from '../accent-store';
import type { ChromaticRamp, HueName } from '../generate-from-accent';
import { RampControls } from '../ramp-controls/ramp-controls';
import { TintControls } from '../tint-controls/tint-controls';

/**
 * What every generator shares: the adjustment controls, previews and export of the parent's
 * {@link AccentStore}, which it also registers as the library's editor. The controls that choose
 * the source colors are projected above the others.
 */
@Component({
  imports: [
    AdjustmentControls,
    EnvExport,
    FieldsetModule,
    FormsModule,
    PrimeNgPreview,
    RampControls,
    SelectButtonModule,
    Swatch,
    TerminalPreview,
    TokenPreview,
    TintControls,
  ],
  selector: 'app-palette-workspace',
  styleUrl: './palette-workspace.scss',
  templateUrl: './palette-workspace.html',
})
export class PaletteWorkspace {
  protected readonly store = inject(AccentStore);

  protected readonly stops = STOPS;
  protected readonly hueNames: readonly HueName[] = [
    'red',
    'yellow',
    'green',
    'cyan',
    'blue',
    'magenta',
  ];
  protected readonly slots = SLOTS;

  protected readonly noAdjustment = NO_ADJUSTMENT;

  protected readonly modes = MODES.map((value) => ({
    label: value === 'dark' ? 'Dark' : 'Light',
    value,
  }));
  /** Mode shown by every preview; both are generated from the same params. */
  protected readonly mode = signal<Mode>('dark');
  protected readonly variant = computed(() => this.store.result().variants[this.mode()]);

  protected readonly previewPalette = computed<PreviewPalette>(() => {
    const { accentRamp, neutralRamp, hueRamps } = this.store.result();
    return {
      primary: accentRamp,
      surface: neutralRamp,
      ...hueRamps,
      tokens: this.variant().tokens,
    };
  });

  /** Ramp edited by the per-ramp controls. */
  protected readonly selectedRamp = signal<ChromaticRamp>('accent');

  constructor() {
    registerAccentEditor(this.store);
  }
}
