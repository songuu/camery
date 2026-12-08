import {GenerationApplication} from './application/generation.js';

/** One host boundary for authenticated project commands. Reads never allocate identities or initialize projects. */
export class ProjectApplication extends GenerationApplication{}
