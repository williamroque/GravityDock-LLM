import { ExecuteNode } from '@gravitydock/types/src/node';
import type { InputDefinition, OutputDefinition, PropertyDefinition, NodeCategory } from '@gravitydock/types/src/property';
import type { GravityDockAPI } from '@gravitydock/types';

declare const gravityDock: GravityDockAPI;

export class PromptModelNode extends ExecuteNode {
    readonly typeId = 'llm.prompt';
    readonly displayName = 'Prompt Model';
    readonly description = 'Sends a prompt to an Ollama or Gemini language model and returns the text response.';
    readonly category: NodeCategory = { name: 'AI', accent: 'cyan-500' };
    readonly visible = true;

    readonly properties: PropertyDefinition[] = [
        { name: 'provider', label: 'Provider', type: 'select', options: [{label: 'Ollama', value: 'Ollama'}, {label: 'Gemini', value: 'Gemini'}], defaultValue: '' },
        { name: 'model', label: 'Model', type: 'string', defaultValue: '' },
        { name: 'system_prompt', label: 'System Prompt', type: 'text', defaultValue: '' },
        { name: 'temperature', label: 'Temperature', type: 'number', defaultValue: 0.7 },
        { name: 'timeout', label: 'Timeout (seconds, 0 = infinite)', type: 'number', defaultValue: 0 }
    ];

    readonly inputs: InputDefinition[] = [
        { name: 'Content', acceptsType: 'core:string' }
    ];

    readonly outputs: OutputDefinition[] = [
        { name: 'Success', outputType: 'core:boolean' },
        { name: 'Result', outputType: 'core:string' },
        { name: 'Error', outputType: 'core:string' }
    ];

    private async getProvider(properties: Record<string, any>): Promise<string> {
        const defaultProvider = await gravityDock.settings.get('defaultProvider') || 'Ollama';
        return properties.provider || defaultProvider;
    }

    private async getModel(provider: string, properties: Record<string, any>): Promise<string> {
        if (properties.model) return properties.model;
        if (provider === 'Ollama') {
            return await gravityDock.settings.get('defaultOllamaModel') || 'llama3';
        } else {
            return await gravityDock.settings.get('defaultGeminiModel') || 'gemini-1.5-flash';
        }
    }

    private withTimeout<T>(promise: Promise<T>, seconds: number): Promise<T> {
        if (!(seconds > 0)) return promise;
        return new Promise<T>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`Request timed out after ${seconds} seconds`)), seconds * 1000);
            promise.then(
                value => { clearTimeout(timer); resolve(value); },
                err => { clearTimeout(timer); reject(err); }
            );
        });
    }

    async evaluate(inputs: Record<string, any>, properties: Record<string, any>): Promise<Record<string, any>> {
        const timeoutSeconds = Number(properties.timeout) || 0;
        const provider = await this.getProvider(properties);
        const model = await this.getModel(provider, properties);
        const content = inputs.Content || '';
        
        try {
            if (provider === 'Ollama') {
                const baseUrl = await gravityDock.settings.get('ollamaUrl') || 'http://localhost:11434';
                
                const response = await this.withTimeout(gravityDock.net.fetch(`${baseUrl}/api/generate`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        model: model,
                        prompt: content,
                        system: properties.system_prompt || undefined,
                        stream: false,
                        options: {
                            temperature: properties.temperature || 0.7
                        }
                    })
                }), timeoutSeconds);
                
                const data = JSON.parse(response.text);
                if (data.error) throw new Error(data.error);
                
                return { Success: true, Result: data.response, Error: '', Event: true };
                
            } else if (provider === 'Gemini') {
                const apiKey = await gravityDock.settings.get('geminiKey');
                if (!apiKey) throw new Error("Gemini API Key is missing in package settings.");
                
                const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
                
                const body: any = {
                    contents: [{
                        parts: [{ text: content }]
                    }],
                    generationConfig: {
                        temperature: properties.temperature || 0.7
                    }
                };
                
                if (properties.system_prompt) {
                    body.systemInstruction = {
                        parts: [{ text: properties.system_prompt }]
                    };
                }
                
                const response = await this.withTimeout(gravityDock.net.fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body)
                }), timeoutSeconds);
                
                const data = JSON.parse(response.text);
                if (data.error) throw new Error(data.error.message || "Unknown Gemini error");
                
                const textResult = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
                return { Success: true, Result: textResult, Error: '', Event: true };
            }
        } catch (e: any) {
            return { Success: false, Result: '', Error: e.message || String(e), Event: true };
        }
        
        return { Success: false, Result: '', Error: 'Unknown provider', Event: true };
    }
}
