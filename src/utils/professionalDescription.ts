/**
 * Texto de la ficha profesional. Vive solo en profiles.professional_description.
 * #217: nunca se completa con la descripción de un oficio; si está vacío, queda vacío.
 */
export function resolveProfessionalDescription(input: {
  professionalDescription?: string | null;
}): string | undefined {
  const written = (input.professionalDescription ?? '').trim();
  return written || undefined;
}
