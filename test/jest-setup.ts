import '@testing-library/jest-dom'

// jsdom n'implémente pas showModal : la fenêtre s'ouvre simplement.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};

// Ni le défilement jusqu'à un élément : il n'y a pas de mise en page.
Element.prototype.scrollIntoView ??= () => {};
