import { BaseService } from './base';
import { GesAuthenticationToken } from '../types/auth';

export class ProjectService extends BaseService {
  static getProjects(credentials: GesAuthenticationToken, year: string) {
    return this.get(credentials, `/me/${year}/projects`);
  }

  /** Travaux pratiques : même structure que les projets (étapes, échéances). */
  static getPracticals(credentials: GesAuthenticationToken, year: string) {
    return this.get(credentials, `/me/${year}/practicals`);
  }

  /** Fichier fourni par l'enseignant (`pf_id`). */
  static downloadProjectFile(credentials: GesAuthenticationToken, id: string, maxBytes: number, signal?: AbortSignal) {
    return this.download(credentials, `/me/projectFiles/${encodeURIComponent(id)}`, maxBytes, signal);
  }

  /** Dépôt d'un groupe (`psf_id`). MyGes le note dans le journal du groupe. */
  static downloadStepFile(credentials: GesAuthenticationToken, id: string, maxBytes: number, signal?: AbortSignal) {
    return this.download(credentials, `/me/projectStepFiles/${encodeURIComponent(id)}`, maxBytes, signal);
  }

  static joinProjectGroup(
    credentials: GesAuthenticationToken,
    projectRcId: number,
    projectId: number,
    projectGroupId: number,
  ) {
    return this.post(
      credentials,
      `/me/courses/${projectRcId}/projects/${projectId}/groups/${projectGroupId}`,
    );
  }

  static quitProjectGroup(
    credentials: GesAuthenticationToken,
    projectRcId: number,
    projectId: number,
    projectGroupId: number,
  ) {
    return this.delete(
      credentials,
      `/me/courses/${projectRcId}/projects/${projectId}/groups/${projectGroupId}`,
    );
  }
}