interface Checkbox {
  readonly label: string;
  /** What it is about, for a screen reader. */
  readonly subject: string;
  readonly checked: boolean;
  readonly pick: () => void;
}

export const checkboxElement = ({ label, subject, checked, pick }: Checkbox): HTMLLabelElement => {
  const element = document.createElement('label');
  const input = document.createElement('input');

  element.className = 'checkbox';
  input.type = 'checkbox';
  input.checked = checked;
  input.setAttribute('aria-label', label + ', ' + subject);
  input.addEventListener('change', pick);
  element.append(input, label);

  return element;
};
