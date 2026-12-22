import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Modal } from '../Modal';

afterEach(cleanup);

function dialog() {
    return (
        <Modal onClose={() => undefined}>
            <h2>Rename</h2>
            <input aria-label="Name" />
            <button>Save</button>
        </Modal>
    );
}

describe('Modal', () => {
    it('is named by its heading and focuses the first field', () => {
        render(dialog());
        expect(screen.getByRole('dialog', { name: 'Rename' })).toBeInTheDocument();
        expect(screen.getByLabelText('Name')).toHaveFocus();
    });

    it('keeps Tab inside and hands focus back on closing', () => {
        const opener = document.body.appendChild(document.createElement('button'));
        opener.focus();
        const view = render(dialog());
        const save = screen.getByText('Save');
        save.focus();
        fireEvent.keyDown(save, { key: 'Tab' });
        expect(screen.getByLabelText('Name')).toHaveFocus();
        view.unmount();
        expect(opener).toHaveFocus();
        opener.remove();
    });
});
