import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { FieldsetModule } from 'primeng/fieldset';
import { ColorInput } from '../../ui/color-input/color-input';
import { AccentStore } from './accent-store';
import { PaletteWorkspace } from './palette-workspace/palette-workspace';

/** Generates a palette from one accent color. */
@Component({
  imports: [ButtonModule, ColorInput, FieldsetModule, PaletteWorkspace, RouterLink],
  providers: [AccentStore],
  selector: 'app-accent-tool',
  template: `
    <h2>Accent</h2>

    <app-palette-workspace>
      <p-fieldset legend="Accent" toggleable>
        <app-color-input
          label="Accent color"
          inputId="accent-color"
          [color]="store.accent()"
          (colorChange)="store.setAccent($event)"
        />
        @if (sourceNames(); as names) {
          <div class="sources">
            <p>
              These ramps have their own color, chosen in
              <a routerLink="/tools/image">From image</a>: {{ names }}.
            </p>
            <button
              pButton
              type="button"
              severity="secondary"
              variant="outlined"
              size="small"
              (click)="store.setSources({})"
            >
              <i class="pi pi-undo" pButtonIcon></i>
              <span pButtonLabel>Generate all from accent</span>
            </button>
          </div>
        }
      </p-fieldset>
    </app-palette-workspace>
  `,
  styles: `
    :host {
      display: block;
    }

    h2 {
      margin: 0 0 0.5rem;
    }

    .sources {
      margin-top: 1rem;
      font-size: 0.875rem;

      p {
        margin: 0 0 0.5rem;
      }

      a {
        color: inherit;
      }
    }
  `,
})
export class AccentTool {
  protected readonly store = inject(AccentStore);

  /** Ramps not generated from the accent, as a list to read; empty when all are. */
  protected readonly sourceNames = computed(() => Object.keys(this.store.sources()).join(', '));
}
