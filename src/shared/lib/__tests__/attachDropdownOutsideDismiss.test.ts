import { attachDropdownOutsideDismiss } from '../attachDropdownOutsideDismiss';

describe('attachDropdownOutsideDismiss', () => {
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
    const detach = attachDropdownOutsideDismiss(container, onDismiss);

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
    const detach = attachDropdownOutsideDismiss(container, onDismiss);

    inside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));

    expect(onDismiss).not.toHaveBeenCalled();

    detach();
    document.body.removeChild(container);
  });

  test('isInside treats portaled panel as inside but still suppresses hero press outside', () => {
    const menu = document.createElement('div');
    menu.className = 'mini-player-context-menu';
    const menuItem = document.createElement('button');
    menuItem.type = 'button';
    menu.appendChild(menuItem);

    const heroButton = document.createElement('button');
    heroButton.type = 'button';

    document.body.appendChild(menu);
    document.body.appendChild(heroButton);

    const onDismiss = jest.fn();
    const onHeroClick = jest.fn();
    heroButton.addEventListener('click', onHeroClick);

    const detach = attachDropdownOutsideDismiss(
      {
        isInside: (target) =>
          target instanceof Element && Boolean(target.closest('.mini-player-context-menu')),
      },
      onDismiss
    );

    menuItem.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(onDismiss).not.toHaveBeenCalled();

    heroButton.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    heroButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onHeroClick).not.toHaveBeenCalled();

    detach();
    document.body.removeChild(menu);
    document.body.removeChild(heroButton);
  });

  test('press on mini-player chrome dismisses and suppresses underlying click', () => {
    const isMiniPlayerMenuInside = (target: Node) =>
      target instanceof Element && Boolean(target.closest('.mini-player-context-menu'));

    const menu = document.createElement('div');
    menu.className = 'mini-player-context-menu';

    const miniPlayer = document.createElement('div');
    miniPlayer.className = 'mini-player';
    const expand = document.createElement('button');
    expand.type = 'button';
    expand.className = 'mini-player__expand';
    miniPlayer.appendChild(expand);

    const pageBackdrop = document.createElement('button');
    pageBackdrop.type = 'button';

    document.body.appendChild(menu);
    document.body.appendChild(miniPlayer);
    document.body.appendChild(pageBackdrop);

    const onDismiss = jest.fn();
    const onExpand = jest.fn();
    const onBackdropClick = jest.fn();
    expand.addEventListener('click', onExpand);
    pageBackdrop.addEventListener('click', onBackdropClick);

    const detach = attachDropdownOutsideDismiss({ isInside: isMiniPlayerMenuInside }, onDismiss);

    expand.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expand.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onExpand).not.toHaveBeenCalled();

    onDismiss.mockClear();

    pageBackdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    pageBackdrop.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onBackdropClick).not.toHaveBeenCalled();

    detach();
    document.body.removeChild(menu);
    document.body.removeChild(miniPlayer);
    document.body.removeChild(pageBackdrop);
  });
});
