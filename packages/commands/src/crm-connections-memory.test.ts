import { describeCrmConnectionsContract } from './crm-connections.contract';
import { createMemoryCrmConnections } from './testing';

describeCrmConnectionsContract('memory', async (now) => createMemoryCrmConnections(now));
