import { beforeEach, describe, expect, it, vi } from 'vitest';

const side = vi.hoisted(() => ({
  intro: vi.fn(async (_profileId: string): Promise<string | null> => null),
  urgencias: vi.fn(async (_workerUserId: string): Promise<boolean> => false),
  priv: vi.fn(async (): Promise<{ birth_date: string | null } | null> => null),
  rpc: vi.fn(),
  getUser: vi.fn(async () => ({ data: { user: { id: 'client-1' } } })),
  from: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  getSupabaseClient: () => ({
    rpc: side.rpc,
    from: side.from,
    auth: { getUser: side.getUser },
  }),
}));

vi.mock('./introVideoSupabase', () => ({
  fetchIntroVideoPath: (profileId: string) => side.intro(profileId),
  playbackUrlForPath: (path: string | null | undefined) =>
    path ? `https://cdn.example/${path}` : null,
}));

vi.mock('./urgenciasSupabase', () => ({
  fetchWorkerAtiendeUrgencias: (workerUserId: string) => side.urgencias(workerUserId),
}));

vi.mock('./supabaseUser', () => ({
  fetchMyProfilePrivate: () => side.priv(),
}));

import {
  fetchWorkerPublicProfileFromSupabase,
  mapPublicWorkerRpcPayload,
} from './workerProfileSupabase';

const WORKER_ID = '570cf8cb-8f21-4229-8397-551e85374106';

function rpcPayload(overrides?: {
  nombre?: string;
  apellido?: string;
  descripcion?: string;
  habilidades?: unknown;
}) {
  return {
    profile: {
      id: WORKER_ID,
      nombre: overrides?.nombre ?? 'Alvaro',
      apellido: overrides?.apellido ?? 'NoDebeVerse',
      oficio: 'Aire acondicionado y climatización',
      rating: 4.5,
      resenas_count: 4,
      total_jobs_done: 4,
      avatar: 'https://cdn.example/alvaro.jpg',
      zona: 'Parque Sarmiento',
      descripcion: overrides?.descripcion ?? 'Hola soy un profesional de oficios multiples',
    },
    habilidades:
      overrides && 'habilidades' in overrides
        ? overrides.habilidades
        : [
            {
              nombre: 'Aire acondicionado y climatización',
              descripcion: 'Instalación y service',
              anos_experiencia: 1,
              es_principal: true,
            },
            {
              nombre: 'Limpieza posobra',
              descripcion: 'Limpieza fina',
              anos_experiencia: 10,
              es_principal: false,
            },
          ],
    resenas: [],
  };
}

describe('mapPublicWorkerRpcPayload', () => {
  it('#217: sin descripción profesional, «Sobre» queda vacío y no copia los oficios', () => {
    const profile = mapPublicWorkerRpcPayload(rpcPayload({ descripcion: '' }));
    expect(profile?.professionalDescription).toBe('');
    const blank = mapPublicWorkerRpcPayload(rpcPayload({ descripcion: '   ' }));
    expect(blank?.professionalDescription).toBe('');
    // Las descripciones de los oficios siguen en cada oficio.
    expect(profile?.trades.length).toBeGreaterThan(0);
    for (const t of profile?.trades ?? []) {
      expect(profile?.professionalDescription).not.toContain(t.description);
    }
  });

  it('arma el perfil con nombre de pila y oficios, sin el apellido', () => {
    const profile = mapPublicWorkerRpcPayload(rpcPayload());
    expect(profile).toMatchObject({
      id: WORKER_ID,
      firstName: 'Alvaro',
      trade: 'Aire acondicionado y climatización',
      ratingAverage: 4.5,
      reviewCount: 4,
      totalJobsDone: 4,
      professionalDescription: 'Hola soy un profesional de oficios multiples',
      avatarUrl: 'https://cdn.example/alvaro.jpg',
    });
    expect(profile?.trades.map((t) => t.title)).toEqual([
      'Aire acondicionado y climatización',
      'Limpieza posobra',
    ]);
    expect(profile?.trades[1]?.yearsExperience).toBe(10);
    expect(profile?.antecedentesPenales).toBe(false);
    expect(profile?.matriculaVerificada).toBe(false);
    expect(JSON.stringify(profile)).not.toContain('NoDebeVerse');
    expect(JSON.stringify(profile)).not.toContain('apellido');
  });

  it('el sello sale de los oficios y no copia el archivo ni el dni', () => {
    const raw = rpcPayload();
    (raw.profile as { antecedentes_penales?: boolean }).antecedentes_penales = true;
    (raw.profile as { matricula_verificada?: boolean }).matricula_verificada = true;
    (raw.profile as { matriculas_verificadas?: string[] }).matriculas_verificadas = [
      'sin_vincular',
    ];
    (raw.profile as { storage_path?: string }).storage_path = 'secreto/certificado.pdf';
    (raw.profile as { numero?: string }).numero = 'MAT-9981';
    (raw.profile as { entidad?: string }).entidad = 'Ente secreto';
    (raw.profile as { dni?: string }).dni = '30111222';
    const profile = mapPublicWorkerRpcPayload(raw);
    expect(profile?.antecedentesPenales).toBe(true);
    expect(profile?.matriculaVerificada).toBe(false);
    expect(profile?.matriculasVerificadas).toEqual([]);
    expect(profile?.firstName).toBe('Alvaro');
    const dumped = JSON.stringify(profile);
    expect(dumped).not.toContain('secreto/certificado.pdf');
    expect(dumped).not.toContain('MAT-9981');
    expect(dumped).not.toContain('Ente secreto');
    expect(dumped).not.toContain('30111222');
    expect(dumped).not.toContain('NoDebeVerse');
  });

  it('un booleano true sin oficios no es matrícula verificada', () => {
    const raw = rpcPayload();
    (raw.profile as { matricula_verificada?: boolean }).matricula_verificada = true;
    const profile = mapPublicWorkerRpcPayload(raw);
    expect(profile?.matriculaVerificada).toBe(false);
    expect(profile?.matriculasVerificadas).toEqual([]);
  });

  it('guarda gas y fumigación y descarta el legado', () => {
    const raw = rpcPayload();
    (raw.profile as { matriculas_verificadas?: string }).matriculas_verificadas =
      '{fumigacion,sin_vincular,gas}';
    const profile = mapPublicWorkerRpcPayload(raw);
    expect(profile?.matriculasVerificadas).toEqual(['gas', 'fumigacion']);
    expect(profile?.matriculaVerificada).toBe(true);
  });

  it('acepta el JSON en string y descarta una inicial de apellido colgada', () => {
    const profile = mapPublicWorkerRpcPayload(
      JSON.stringify(rpcPayload({ nombre: 'Horacio T.' })),
    );
    expect(profile?.firstName).toBe('Horacio');
  });

  it('sin oficios no hay perfil público', () => {
    expect(mapPublicWorkerRpcPayload(rpcPayload({ habilidades: [] }))).toBeNull();
    expect(mapPublicWorkerRpcPayload(null)).toBeNull();
    expect(mapPublicWorkerRpcPayload({ profile: { id: WORKER_ID, nombre: 'Alvaro' } })).toBeNull();
  });
});

describe('fetchWorkerPublicProfileFromSupabase', () => {
  beforeEach(() => {
    side.intro.mockReset();
    side.urgencias.mockReset();
    side.priv.mockReset();
    side.rpc.mockReset();
    side.from.mockReset();
    side.getUser.mockReset();
    side.intro.mockResolvedValue('videos/intro.mp4');
    side.urgencias.mockResolvedValue(true);
    side.priv.mockResolvedValue({ birth_date: '1990-01-02' });
    side.getUser.mockResolvedValue({ data: { user: { id: 'client-1' } } });
    side.from.mockImplementation(() => {
      throw new Error('no se debe leer profiles directo');
    });
  });

  it('usa get_public_worker_profile y no consulta profiles directo', async () => {
    side.rpc.mockImplementation(async (name: string) => {
      if (name === 'get_public_worker_profile') {
        return { data: rpcPayload(), error: null };
      }
      if (name === 'fetch_worker_trades') {
        return {
          data: [
            {
              nombre_oficio: 'Limpieza posobra',
              foto_url: 'https://cdn.example/foto.jpg',
              photo_urls: ['https://cdn.example/foto.jpg', 'https://cdn.example/foto-2.jpg'],
            },
          ],
          error: null,
        };
      }
      return { data: null, error: { message: 'rpc desconocido' } };
    });

    const profile = await fetchWorkerPublicProfileFromSupabase(WORKER_ID);
    expect(side.rpc).toHaveBeenCalledWith('get_public_worker_profile', {
      p_worker_id: WORKER_ID,
    });
    expect(side.from).not.toHaveBeenCalled();
    expect(profile?.firstName).toBe('Alvaro');
    expect(profile?.introVideoUrl).toBe('https://cdn.example/videos/intro.mp4');
    expect(profile?.atiendeUrgencias).toBe(true);
    expect(profile?.trades.find((t) => t.title === 'Limpieza posobra')?.photoUrls).toEqual([
      'https://cdn.example/foto.jpg',
      'https://cdn.example/foto-2.jpg',
    ]);
    expect(JSON.stringify(profile)).not.toContain('NoDebeVerse');
  });

  it('si el RPC no publica el perfil, no inventa uno', async () => {
    side.rpc.mockResolvedValue({ data: null, error: null });
    await expect(fetchWorkerPublicProfileFromSupabase(WORKER_ID)).resolves.toBeNull();
    expect(side.from).not.toHaveBeenCalled();
  });

  it('un fallo de video, urgencias o fotos no borra el perfil', async () => {
    side.intro.mockRejectedValue(new Error('video caído'));
    side.urgencias.mockRejectedValue(new Error('urgencias caídas'));
    side.rpc.mockImplementation(async (name: string) => {
      if (name === 'get_public_worker_profile') {
        return { data: rpcPayload({ nombre: 'Farmeador', descripcion: 'Electricista' }), error: null };
      }
      if (name === 'fetch_worker_trades') {
        throw new Error('fotos caídas');
      }
      return { data: null, error: { message: 'rpc desconocido' } };
    });

    const profile = await fetchWorkerPublicProfileFromSupabase(WORKER_ID);
    expect(profile?.firstName).toBe('Farmeador');
    expect(profile?.professionalDescription).toBe('Electricista');
    expect(profile?.trades).toHaveLength(2);
    expect(profile?.introVideoUrl).toBeNull();
    expect(profile?.atiendeUrgencias).toBe(false);
    expect(profile?.trades.every((t) => !t.photoUrls)).toBe(true);
  });

  it('sin la función de confianza usa los oficios del perfil público', async () => {
    side.rpc.mockImplementation(async (name: string) => {
      if (name === 'get_public_worker_profile') {
        const raw = rpcPayload();
        (raw.profile as { matricula_verificada?: boolean }).matricula_verificada = true;
        (raw.profile as { matriculas_verificadas?: string }).matriculas_verificadas =
          '{gas,fumigacion,sin_vincular}';
        return { data: raw, error: null };
      }
      if (name === 'worker_public_trust') {
        return { data: null, error: { message: 'permission denied for function worker_public_trust' } };
      }
      return { data: [], error: null };
    });

    const profile = await fetchWorkerPublicProfileFromSupabase(WORKER_ID);
    expect(profile?.matriculasVerificadas).toEqual(['gas', 'fumigacion']);
    expect(profile?.matriculaVerificada).toBe(true);
  });

  it('la confianza autenticada no deja el tilde del legado', async () => {
    side.rpc.mockImplementation(async (name: string) => {
      if (name === 'get_public_worker_profile') {
        const raw = rpcPayload();
        (raw.profile as { matricula_verificada?: boolean }).matricula_verificada = true;
        (raw.profile as { antecedentes_penales?: boolean }).antecedentes_penales = false;
        return { data: raw, error: null };
      }
      if (name === 'worker_public_trust') {
        return {
          data: [
            {
              profile_id: WORKER_ID,
              antecedentes_penales: true,
              matriculas_verificadas: ['sin_vincular'],
            },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    });

    const profile = await fetchWorkerPublicProfileFromSupabase(WORKER_ID);
    expect(profile?.antecedentesPenales).toBe(true);
    expect(profile?.matriculasVerificadas).toEqual([]);
    expect(profile?.matriculaVerificada).toBe(false);
  });

  it('la fecha propia que falla no borra el perfil', async () => {
    side.getUser.mockResolvedValue({ data: { user: { id: WORKER_ID } } });
    side.priv.mockRejectedValue(new Error('privado caído'));
    side.rpc.mockImplementation(async (name: string) => {
      if (name === 'get_public_worker_profile') return { data: rpcPayload(), error: null };
      return { data: [], error: null };
    });

    const profile = await fetchWorkerPublicProfileFromSupabase(WORKER_ID);
    expect(profile?.firstName).toBe('Alvaro');
    expect(profile?.birthDate).toBeUndefined();
  });
});
