import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MATRICULA_EDITAR_AVISO, matriculaBloqueada, parseMyMatriculas } from './matriculaVerificada';

const read = (rel: string) => readFileSync(resolve(__dirname, '..', rel), 'utf8');

describe('#219 matrícula aprobada bloqueada hasta tocar «Editar matrícula»', () => {
  it('bloquea solo si el oficio está aprobado y no se pidió editar', () => {
    expect(matriculaBloqueada({ status: 'aprobada' }, false)).toBe(true);
    expect(matriculaBloqueada({ status: 'aprobada' }, true)).toBe(false);
    expect(matriculaBloqueada({ status: 'pendiente' }, false)).toBe(false);
    expect(matriculaBloqueada({ status: 'rechazada' }, false)).toBe(false);
    expect(matriculaBloqueada(null, false)).toBe(false);
    expect(matriculaBloqueada(undefined, false)).toBe(false);
  });

  it('avisa que lo nuevo se revalida (#77)', () => {
    expect(MATRICULA_EDITAR_AVISO).toMatch(/vuelve a revisar/);
  });

  it('la tarjeta por oficio bloquea campos y fotos y ofrece el botón', () => {
    const src = read('components/profile/MatriculaCard.tsx');
    expect(src).toContain('matriculaBloqueada(row, editando)');
    expect(src).toContain('Editar matrícula');
    expect(src.match(/editable=\{puedeCargar && !busy && !bloqueada\}/g)).toHaveLength(2);
    expect(src).toContain('bloqueada ? undefined : () => removeSaved(foto)');
    expect(src).toContain('setEditando(false)');
  });

  it('ya no hay recuadro «Matrícula anterior» sin oficio vinculado', () => {
    const lista = read('components/profile/MatriculasPorOficio.tsx');
    expect(lista).not.toMatch(/Legado/);
    expect(lista).toContain('cards.length === 0');
    expect(() => read('components/profile/MatriculaLegadoCard.tsx')).toThrow();
    expect(read('components/profile/MatriculaCard.tsx')).not.toMatch(/Matrícula anterior/i);
  });

  it('el legado del servidor sigue sin convertirse en oficio', () => {
    const parsed = parseMyMatriculas({
      oficios: [],
      legado: { status: 'aprobada', numero: '1', entidad: 'X', fotos: [] },
    });
    expect(parsed.oficios).toHaveLength(0);
  });
});
