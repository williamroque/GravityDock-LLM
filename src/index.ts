import { PromptModelNode } from './nodes/PromptModelNode';
import { GenerateEmbeddingNode } from './nodes/GenerateEmbeddingNode';
import { GenerateDataframeNode } from './nodes/GenerateDataframeNode';
import type { GravityDockAPI } from '@gravitydock/types';

declare const gravityDock: GravityDockAPI;

const nodes = [
    new PromptModelNode(),
    new GenerateEmbeddingNode(),
    new GenerateDataframeNode()
];

const serializableNodes = nodes.map(n => ({
    typeId: n.typeId,
    displayName: n.displayName,
    description: n.description,
    category: n.category,
    nodeInterface: n.nodeInterface,
    visible: n.visible,
    inputs: n.inputs,
    outputs: n.outputs,
    properties: n.properties,
    dynamicInputs: n.dynamicInputs,
    dynamicOutputs: n.dynamicOutputs
}));

gravityDock.registerNodes(serializableNodes);

gravityDock.onEvaluateNode(async ({ typeId, inputs, properties }: any) => {
    const node = nodes.find(n => n.typeId === typeId);
    if (!node) {
        throw new Error(`Unknown node type: ${typeId}`);
    }

    const deserialize = (obj: any): any => {
        if (!obj || typeof obj !== 'object') return obj;
        if (obj.__arqueroCols && typeof obj.__arqueroCols === 'object') {
            const cols = Array.isArray(obj.columns) ? obj.columns : Object.keys(obj.__arqueroCols);
            const firstCol = cols.length > 0 ? obj.__arqueroCols[cols[0]] : [];
            const rowCount = firstCol ? Math.min(firstCol.length || 0, 50) : 0;
            const rows: Record<string, any>[] = [];
            for (let i = 0; i < rowCount; i++) {
                const row: Record<string, any> = {};
                for (const c of cols) row[c] = obj.__arqueroCols[c]?.[i];
                rows.push(row);
            }
            return { __arqueroData: rows, columns: cols };
        }
        if (obj.__dfRef === 1 && Array.isArray(obj.sampleRows)) {
            return { __arqueroData: obj.sampleRows, columns: obj.columns };
        }
        if (obj.__arqueroData) {
            return (globalThis as any).aq ? (globalThis as any).aq.from(obj.__arqueroData) : obj.__arqueroData;
        }
        if (ArrayBuffer.isView(obj) || obj instanceof ArrayBuffer) return obj;
        if (Array.isArray(obj)) return obj.map(deserialize);
        const res: any = {};
        for (const k in obj) res[k] = deserialize(obj[k]);
        return res;
    };

    const serialize = (obj: any): any => {
        if (!obj) return obj;
        // Duck-type check for Arquero table
        if (typeof obj.numRows === 'function' && typeof obj.columnNames === 'function') {
            return { __arqueroData: obj.objects() };
        }
        if (Array.isArray(obj)) return obj.map(serialize);
        if (typeof obj === 'object') {
            const res: any = {};
            for (const k in obj) res[k] = serialize(obj[k]);
            return res;
        }
        return obj;
    };

    // We don't have arquero imported in index.ts directly, but if we did we could deserialize properly.
    // Actually, GenerateDataframeNode already handles __arqueroData. But for serialization, we definitely need it.
    
    const parsedInputs = deserialize(inputs);
    const result = await node.evaluate(parsedInputs, properties);
    return serialize(result);
});
