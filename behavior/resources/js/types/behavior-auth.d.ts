declare module '@/vendor/behavior-auth/useBehaviorTracker' {
    export interface BehaviorPayload {
        device_type: 'desktop' | 'mobile';
        features: Record<string, number>;
    }

    export function useBehaviorTracker(): {
        getBehaviorPayload: () => BehaviorPayload;
        resetBehavior: () => void;
    };
}