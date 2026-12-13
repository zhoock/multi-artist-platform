import { attachHeaderDropdownOutsideDismiss } from '../headerDropdownOutsideDismiss';

describe('attachHeaderDropdownOutsideDismiss', () => {
  test('suppresses click on underlying control after outside mousedown', () => {
    const container = document.createElement('div');
    const inside = document.createElement('button');
    const outside = document.createElement('button');
    outside.type = 'button';
    inside.type = 'button';
    container.appendChild(inside);
    document.body.appendChild(container);
    document.body.appendChild(outside);

    const onDismiss = jest.fn();
    const detach = attachHeaderDropdownOutsideDismiss(container, onDismiss);

    const onOutsideClick = jest.fn();
    outside.addEventListener('click', onOutsideClick);

    outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    outside.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onOutsideClick).not.toHaveBeenCalled();

    detach();
    document.body.removeChild(container);
    document.body.removeChild(outside);
  });

  test('does not dismiss on press inside container', () => {
    const container = document.createElement('div');
    const inside = document.createElement('button');
    inside.type = 'button';
    container.appendChild(inside);
    document.body.appendChild(container);

    const onDismiss = jest.fn();
    const detach = attachHeaderDropdownOutsideDismiss(container, onDismiss);

    inside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));

    expect(onDismiss).not.toHaveBeenCalled();

    detach();
    document.body.removeChild(container);
  });
});
