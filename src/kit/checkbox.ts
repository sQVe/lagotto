interface Checkbox {
  readonly label: string;
  readonly checked: boolean;
  readonly pick: () => void;
}

export const checkboxElement = ({ label, checked, pick }: Checkbox): HTMLLabelElement => {
  const element = document.createElement('label');
  const input = document.createElement('input');

  element.className = 'checkbox';
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', pick);
  element.append(input, label);

  return element;
};
