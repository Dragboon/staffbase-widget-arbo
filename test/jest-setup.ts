import '@testing-library/jest-dom'

// jsdom n'implémente pas showModal : la fenêtre s'ouvre simplement.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
