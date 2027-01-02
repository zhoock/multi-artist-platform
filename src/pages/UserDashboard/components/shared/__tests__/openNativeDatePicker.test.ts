import { openNativeDatePicker } from '../openNativeDatePicker';

describe('openNativeDatePicker', () => {
  it('calls showPicker when supported', () => {
    const showPicker = jest.fn();
    const input = document.createElement('input');
    input.type = 'date';
    Object.defineProperty(input, 'showPicker', { value: showPicker });

    openNativeDatePicker(input);

    expect(showPicker).toHaveBeenCalledTimes(1);
  });

  it('skips disabled inputs', () => {
    const showPicker = jest.fn();
    const input = document.createElement('input');
    input.type = 'date';
    input.disabled = true;
    Object.defineProperty(input, 'showPicker', { value: showPicker });

    openNativeDatePicker(input);

    expect(showPicker).not.toHaveBeenCalled();
  });

  it('ignores showPicker errors when the picker is already open', () => {
    const showPicker = jest.fn(() => {
      throw new DOMException('Already open', 'InvalidStateError');
    });
    const input = document.createElement('input');
    input.type = 'date';
    Object.defineProperty(input, 'showPicker', { value: showPicker });

    expect(() => openNativeDatePicker(input)).not.toThrow();
  });
});
