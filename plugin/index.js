import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const captures = ['sleigh.log', 'control.csv', 'probe'];
const execute = promisify(execFile);

export async function inspect(capture) {
  if (!captures.includes(capture)) throw new Error('Unknown bench capture');
  const args = ['sandbox', 'exec', 'busguard', '--', '/usr/local/bin/python',
    '-IB', ...(capture === 'probe' ? ['/opt/busguard/live_probe.py'] :
      ['/opt/busguard/worker.py', '--openshell', capture])];
  const { stdout } = await execute('openshell', args, { timeout: 20000, maxBuffer: 65536 });
  return stdout;
}

export default {
  id: 'busguard',
  name: 'BUSGUARD',
  register(api) {
    api.registerCli(({ program }) => {
      program.command("busguard").description("Triage a CAN bench incident")
        .option("--offline", "Use OpenShell Prover and isolated Docker").action(triage);
    }, { descriptors: [{ name: "busguard", description: "Triage a CAN bench incident", hasSubcommands: false }] });
    api.registerTool({
      name: 'busguard_inspect',
      description: 'Decode a synthetic bench capture in OpenShell or run safe denial probes.',
      parameters: {
        type: 'object', additionalProperties: false, required: ['capture'],
        properties: { capture: { type: 'string', enum: captures } },
      },
      async execute(_id, { capture }) {
        return { content: [{ type: 'text', text: await (process.env.BUSGUARD_OFFLINE === '1' ? inspectOffline(capture) : inspect(capture)) }] };
      },
    });
  },
};

async function inspectOffline(capture) {
  if (!captures.includes(capture)) throw new Error('Unknown bench capture');
  const { stdout } = await execute('docker', [
    'run', '--rm', '--network', 'none', '--cap-drop', 'ALL', '--security-opt',
    'no-new-privileges', '--tmpfs', '/workspace/reports:mode=1777',
    'busguard:local', 'python', '-IB', '/opt/busguard/worker.py', capture === 'probe' ? '--probe' : capture,
  ], { timeout: 20000, maxBuffer: 65536 });
  return stdout;
}

async function triage({ offline }) {
  let read = inspect;
  if (offline) {
    const cwd = process.cwd();
    console.log('01 / OpenShell Prover  ·  proposed curl egress');
    try {
      await execute('openshell-prover', ['check', '--boundary', 'policy.yaml', 'export-denied.yaml'], { cwd });
      throw new Error('Expected policy violation. Stopping.');
    } catch (err) {
      if (err.code !== 1 || !err.stdout.includes('exceeds_boundary')) throw err;
      console.log(err.stdout.trim());
    }
    read = inspectOffline;
  }
  console.log('02 / Runtime checks  ·  ' + (offline ? 'Docker + Landlock + seccomp' : 'OpenShell managed isolation'));
  console.log(await read('probe'));
  const control = await read('control.csv');
  const incident = await read('sleigh.log');
  const peak = text => Number(text.match(/Peak coolant \*\*([\d.-]+)/)[1]);
  console.log('03 / Incident vs control  ·  coolant delta %d °C', peak(incident) - peak(control));
  console.log(incident);
}
