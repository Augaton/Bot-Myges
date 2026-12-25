// Limite de fréquence par clé (ID Discord…), sur une fenêtre glissante.

export class RateLimiter {
    private readonly max: number;
    private readonly windowMs: number;
    private readonly hits = new Map<string, number[]>();
    private nextSweep = 0;

    constructor(max: number, windowMs: number) {
        this.max = max;
        this.windowMs = windowMs;
    }

    /** Retire le dernier passage de `key` (essai qui ne doit finalement pas compter). */
    forgive(key: string) {
        this.hits.get(key)?.pop();
    }

    /** Enregistre un passage ; faux si `key` a déjà atteint la limite (rien n'est alors compté). */
    hit(key: string): boolean {
        const now = Date.now();
        this.sweep(now);
        const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
        if (recent.length >= this.max) return false;
        this.hits.set(key, [...recent, now]);
        return true;
    }

    /**
     * Ménage : la map ne garde que les clés récentes. Une fois par fenêtre et non à chaque
     * passage : certaines clés sont des réseaux, qu'un visiteur en IPv6 peut multiplier, et
     * chaque requête parcourrait alors toute la map.
     */
    private sweep(now: number) {
        if (now < this.nextSweep) return;
        this.nextSweep = now + this.windowMs;
        for (const [key, times] of this.hits) {
            if (!times.length || now - times[times.length - 1] >= this.windowMs) this.hits.delete(key);
        }
    }
}
