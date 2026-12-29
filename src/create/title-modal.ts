import { App, ButtonComponent, Modal, Notice, Setting, TextComponent } from 'obsidian';
import { titleError } from 'dotted-folgezettel';

export interface TitleModalOptions {
	heading: string;
	/** The ID the note will get. */
	id: string;
	/** The title to start with. */
	title?: string;
	/** The label of the button that submits the title. */
	button: string;
	/** Gets the trimmed title, blank for none. It closes the modal, or has it say why the title or ID was refused. */
	submit: (title: string, modal: TitleModal) => Promise<void>;
}

/**
 * Asks for a note's title, showing the ID it will get. A title that would make a bad filename shows an error and
 * keeps the modal open.
 */
export class TitleModal extends Modal {
	private id: string;
	private idEl?: HTMLElement;
	private errorEl?: HTMLElement;
	private button?: ButtonComponent;
	private submitting = false;
	private closed = false;

	constructor(
		app: App,
		private readonly options: TitleModalOptions,
	) {
		super(app);
		this.id = options.id;
	}

	onOpen(): void {
		const { contentEl, options } = this;
		this.setTitle(options.heading);
		contentEl.addClass('compass-new-note');
		this.idEl = contentEl.createDiv({ cls: 'compass-new-note-id', text: `ID: ${this.id}` });

		// Not a Setting row, which squeezes the input to the right: the title gets the modal's full width.
		const field = contentEl.createDiv({ cls: 'compass-new-note-field' });
		field.createEl('label', { text: 'Title', attr: { for: 'compass-new-note-title' } });
		const text = new TextComponent(field).setPlaceholder('Optional').setValue(options.title ?? '');
		text.inputEl.id = 'compass-new-note-title';
		text.onChange(() => this.errorEl?.setText(''));
		text.inputEl.addEventListener('keydown', (evt) => {
			if (evt.key !== 'Enter' || evt.isComposing) return;
			evt.preventDefault();
			void this.submit(text.getValue());
		});
		text.inputEl.win.setTimeout(() => text.inputEl.focus());
		this.errorEl = contentEl.createDiv({ cls: 'compass-new-note-error' });
		new Setting(contentEl).addButton((button) => {
			this.button = button
				.setButtonText(options.button)
				.setCta()
				.onClick(() => void this.submit(text.getValue()));
		});
	}

	onClose(): void {
		this.closed = true;
		this.contentEl.empty();
	}

	/** Says why what the user submitted was refused, keeping the title they typed, and shows `id` if the note would now get another. */
	refuse(reason: string, id = this.id): void {
		if (this.closed) {
			new Notice(reason);
			return;
		}
		this.id = id;
		this.idEl?.setText(`ID: ${id}`);
		this.errorEl?.setText(reason);
	}

	private async submit(title: string): Promise<void> {
		if (this.submitting) return;
		const message = titleError(this.id, title);
		if (message) {
			this.refuse(message);
			return;
		}
		this.submitting = true;
		this.button?.setDisabled(true);
		try {
			await this.options.submit(title.trim(), this);
		} finally {
			this.submitting = false;
			this.button?.setDisabled(false);
		}
	}
}
