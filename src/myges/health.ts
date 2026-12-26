// Santé des lectures de MyGES, tous comptes confondus : de quoi prévenir le propriétaire
// quand plus rien ne passe (voir tasks/ownerAlerts).
let failingSince: number | null = null;
let lastFailure = 0;

/** Une seule réussite suffit : la panne n'est plus générale. */
export function noteRead(ok: boolean) {
  if (ok) {
    failingSince = null;
    return;
  }
  lastFailure = Date.now();
  failingSince ??= lastFailure;
}

/**
 * Date du premier échec si, depuis, toutes les lectures ont échoué pendant au moins `ms` ;
 * sinon null. Mesuré entre deux échecs, pas jusqu'à maintenant : sans personne à lire,
 * un échec isolé ne vaut pas une panne.
 */
export const outageSince = (ms: number): number | null => (failingSince !== null && lastFailure - failingSince >= ms ? failingSince : null);
