import { useCallback, useEffect, useRef } from 'react';
import { BehaviorCollector } from './behavior-collector';

export function useBehaviorTracker() {
    const collectorRef = useRef(null);

    useEffect(() => {
        const collector = new BehaviorCollector();
        collector.start();
        collectorRef.current = collector;

        return () => {
            collector.stop();
        };
    }, []);

    const getBehaviorPayload = useCallback(() => {
        if (!collectorRef.current) {
            return { device_type: 'desktop', features: {} };
        }
        return collectorRef.current.getPayload();
    }, []);

    const resetBehavior = useCallback(() => {
        collectorRef.current?.reset();
    }, []);

    return { getBehaviorPayload, resetBehavior };
}