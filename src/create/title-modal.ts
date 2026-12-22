import { App, Modal, Setting, TextComponent } from 'obsidian';
import { titleError } from 'dotted-folgezettel';

/**
 * Asks for a new note's title, showing the ID it will get. `create` gets the trimmed title, blank for
 * none; a title that would make a bad filename shows an error and keeps the modal open.
 */
export class TitleModal extends Modal {
	constructor(
		app: App,
		private readonly heading: string,
		private readonly id: string,
		private readonly create: (title: string) => Promise<void>,
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		this.setTitle(this.heading);
		contentEl.addClass('compass-new-note');
		contentEl.createDiv({ cls: 'compass-new-note-id', text: `ID: ${this.id}` });

		let title = '';
		const submit = async () => {
			const message = titleError(this.id, title);
			if (message) {
				error.setText(message);
				return;
			}
			this.close();
			await this.create(title.trim());
		};

		// Not a Setting row, which squeezes the input to the right: the title gets the modal's full width.
		const field = contentEl.createDiv({ cls: 'compass-new-note-field' });
		field.createEl('label', { text: 'Title', attr: { for: 'compass-new-note-title' } });
		const text = new TextComponent(field).setPlaceholder('Optional');
		text.inputEl.id = 'compass-new-note-title';
		text.onChange((value) => {
			title = value;
			error.setText('');
		});
		text.inputEl.addEventListener('keydown', (evt) => {
			if (evt.key !== 'Enter' || evt.isComposing) return;
			evt.preventDefault();
			void submit();
		});
		text.inputEl.win.setTimeout(() => text.inputEl.focus());
		const error = contentEl.createDiv({ cls: 'compass-new-note-error' });
		new Setting(contentEl).addButton((button) =>
			button
				.setButtonText('Create')
				.setCta()
				.onClick(() => void submit()),
		);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
