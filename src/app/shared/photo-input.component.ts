import { Component, inject, input, output, signal } from '@angular/core';
import { photoIssue } from '../core/validators';
import { FeedbackService } from '../core/feedback.service';

/** Selector de fotografía: galería o cámara del teléfono, o archivo desde la computadora. */
@Component({
  selector: 'app-photo-input',
  template: `
    <label class="photo-drop" [class.photo-drop--filled]="previewUrl()">
      @if (previewUrl(); as src) {
        <img [src]="src" alt="Vista previa de la fotografía seleccionada" class="photo-drop__preview" />
        <span class="photo-drop__change">Cambiar fotografía</span>
      } @else {
        <span class="photo-drop__icon" aria-hidden="true">📷</span>
        <span class="photo-drop__hint">Toca para elegir tu fotografía</span>
        <span class="photo-drop__small">Desde la galería o la cámara · JPG, PNG o WEBP · máximo {{ maxMb() }} MB</span>
      }
      <input type="file" class="visually-hidden" accept="image/jpeg,image/png,image/webp"
             (change)="onChange($event)" [attr.aria-label]="'Seleccionar fotografía, máximo ' + maxMb() + ' MB'" />
    </label>
  `,
})
export class PhotoInputComponent {
  private readonly feedback = inject(FeedbackService);
  readonly maxMb = input(5);
  readonly fileSelected = output<File>();
  readonly previewUrl = signal<string | null>(null);

  onChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const issue = photoIssue(file, this.maxMb());
    if (issue) {
      this.feedback.error(issue);
      input.value = '';
      return;
    }
    const previous = this.previewUrl();
    if (previous) URL.revokeObjectURL(previous);
    this.previewUrl.set(URL.createObjectURL(file));
    this.fileSelected.emit(file);
  }
}
