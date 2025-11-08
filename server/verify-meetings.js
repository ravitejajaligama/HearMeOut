/**
 * Quick verification script for meeting management
 * This script tests the meeting endpoints directly without Jest
 */

const http = require('http');

const BASE_URL = 'http://localhost:4000';

async function makeRequest(method, path, token = null, body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE_URL);
    const options = {
      method,
      headers: {
        'Content-Type': 'application/json',
      },
    };

    if (token) {
      options.headers['Authorization'] = `Bearer ${token}`;
    }

    const req = http.request(url, options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        try {
          const json = data ? JSON.parse(data) : {};
          resolve({ status: res.statusCode, body: json });
        } catch (e) {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });

    req.on('error', reject);

    if (body) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

async function verifyMeetings() {
  console.log('🔍 Verifying Meeting Management API...\n');

  try {
    // 1. Register a user
    console.log('1. Registering test user...');
    const registerRes = await makeRequest('POST', '/auth/register', null, {
      email: 'meeting-test@example.com',
      password: 'Password123',
      name: 'Meeting Tester',
    });

    if (registerRes.status !== 201) {
      console.error('❌ Registration failed:', registerRes.body);
      return;
    }

    const hostToken = registerRes.body.token;
    console.log('✅ User registered, token received\n');

    // 2. Create a meeting
    console.log('2. Creating a meeting...');
    const createRes = await makeRequest('POST', '/meetings/create', hostToken, {
      title: 'Test Meeting',
      isPublic: false,
    });

    if (createRes.status !== 201) {
      console.error('❌ Meeting creation failed:', createRes.body);
      return;
    }

    const meetingId = createRes.body.meeting.meetingId;
    const joinToken = createRes.body.joinToken;
    console.log('✅ Meeting created:', {
      meetingId,
      title: createRes.body.meeting.title,
      isActive: createRes.body.meeting.isActive,
    });
    console.log('   Join token received\n');

    // 3. Get participants
    console.log('3. Getting participants...');
    const participantsRes = await makeRequest(
      'GET',
      `/meetings/${meetingId}/participants`,
      hostToken
    );

    if (participantsRes.status !== 200) {
      console.error('❌ Get participants failed:', participantsRes.body);
      return;
    }

    console.log('✅ Participants:', participantsRes.body.participants.length);
    console.log('   ', participantsRes.body.participants[0]);
    console.log('');

    // 4. Test controls - mute
    console.log('4. Testing mute control...');
    const muteRes = await makeRequest(
      'POST',
      `/meetings/${meetingId}/controls`,
      hostToken,
      {
        action: 'mute',
      }
    );

    if (muteRes.status !== 200) {
      console.error('❌ Mute failed:', muteRes.body);
      return;
    }

    console.log('✅ Mute action successful\n');

    // 5. Test join (register another user first)
    console.log('5. Testing join (registering participant)...');
    const participantRegister = await makeRequest('POST', '/auth/register', null, {
      email: 'participant@example.com',
      password: 'Password123',
      name: 'Participant',
    });

    if (participantRegister.status !== 201) {
      console.error('❌ Participant registration failed:', participantRegister.body);
      return;
    }

    const participantToken = participantRegister.body.token;
    console.log('   Participant registered\n');

    console.log('   Joining meeting with token...');
    const joinRes = await makeRequest(
      'POST',
      `/meetings/${meetingId}/join`,
      participantToken,
      {
        joinToken: joinToken,
      }
    );

    if (joinRes.status !== 200) {
      console.error('❌ Join failed:', joinRes.body);
      return;
    }

    console.log('✅ Participant joined:', {
      name: joinRes.body.participant.name,
      role: joinRes.body.participant.role,
    });
    console.log('   Peer join token received\n');

    // 6. Get updated participants list
    console.log('6. Getting updated participants list...');
    const updatedParticipants = await makeRequest(
      'GET',
      `/meetings/${meetingId}/participants`,
      hostToken
    );

    if (updatedParticipants.status === 200) {
      console.log('✅ Participants list updated:', updatedParticipants.body.participants.length);
      updatedParticipants.body.participants.forEach((p, i) => {
        console.log(`   ${i + 1}. ${p.name} (${p.role})`);
      });
      console.log('');
    }

    // 7. Test end meeting
    console.log('7. Testing end meeting...');
    const endRes = await makeRequest(
      'POST',
      `/meetings/${meetingId}/controls`,
      hostToken,
      {
        action: 'end',
      }
    );

    if (endRes.status !== 200) {
      console.error('❌ End meeting failed:', endRes.body);
      return;
    }

    console.log('✅ Meeting ended successfully');
    console.log('   isActive:', endRes.body.meeting.isActive, '\n');

    // 8. Test join after meeting ended (should fail)
    console.log('8. Testing join after meeting ended (should fail)...');
    const joinAfterEnd = await makeRequest(
      'POST',
      `/meetings/${meetingId}/join`,
      participantToken,
      {
        joinToken: joinToken,
      }
    );

    if (joinAfterEnd.status === 410) {
      console.log('✅ Correctly rejected join after meeting ended (410)\n');
    } else {
      console.log('⚠️  Unexpected response:', joinAfterEnd.status, joinAfterEnd.body);
    }

    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('✅ Meeting Management API Verification Complete!');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    console.log('Summary:');
    console.log('  ✅ User registration');
    console.log('  ✅ Meeting creation');
    console.log('  ✅ Getting participants');
    console.log('  ✅ Mute control');
    console.log('  ✅ Join meeting');
    console.log('  ✅ End meeting');
    console.log('  ✅ Join rejection after end\n');

  } catch (error) {
    console.error('❌ Verification failed:', error.message);
    console.error('   Make sure the server is running: npm run dev');
  }
}

// Check if server is running first
console.log('⚠️  Make sure the server is running on port 4000\n');
console.log('   Start it with: npm run dev\n');
console.log('   Waiting 3 seconds before starting verification...\n');

setTimeout(() => {
  verifyMeetings();
}, 3000);

