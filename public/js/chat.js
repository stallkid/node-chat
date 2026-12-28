function scrollToBottom () {
  var messages = jQuery('#messages');
  var newMessage = messages.children('li:last-child');
  var clientHeight = messages.prop('clientHeight');
  var scrollTop = messages.prop('scrollTop');
  var scrollHeight = messages.prop('scrollHeight');
  var newMessageHeight = newMessage.innerHeight();
  var lastMessageHeight = newMessage.prev().innerHeight();

  if (clientHeight + scrollTop + newMessageHeight + lastMessageHeight >= scrollHeight) {
    messages.scrollTop(scrollHeight);
  }
}

function renderUsers (users) {
  var ol = jQuery('<ol></ol>');
  users.forEach(function (user) {
    ol.append(jQuery('<li></li>').text(user));
  });
  jQuery('#users').html(ol);
}

function renderMessage (message) {
  var formattedTime = moment(message.createdAt).format('h:mm a');
  var html = Mustache.render(jQuery('#message-template').html(), {
    text: message.text,
    from: message.from,
    createdAt: formattedTime
  });
  jQuery('#messages').append(html);
  scrollToBottom();
}

function renderLocationMessage (message) {
  var formattedTime = moment(message.createdAt).format('h:mm a');
  var html = Mustache.render(jQuery('#location-message-template').html(), {
    from: message.from,
    url: message.url,
    createdAt: formattedTime
  });
  jQuery('#messages').append(html);
  scrollToBottom();
}

function startCloudflareChat (params) {
  var storageKey = 'node-chat-user-' + params.room;
  var userId = sessionStorage.getItem(storageKey);
  if (!userId) {
    userId = window.crypto && window.crypto.randomUUID
      ? window.crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2);
    sessionStorage.setItem(storageKey, userId);
  }

  var socket;
  var stopped = false;
  var reconnectTimer;
  var reconnectDelay = 1000;

  function connect () {
    if (stopped) {
      return;
    }

    var endpoint = new URL('/api/chat', window.location.href);
    endpoint.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    endpoint.searchParams.set('name', params.name || '');
    endpoint.searchParams.set('room', params.room || '');
    endpoint.searchParams.set('userId', userId);
    socket = new WebSocket(endpoint.toString());

    socket.addEventListener('open', function () {
      reconnectDelay = 1000;
    });

    socket.addEventListener('message', function (event) {
      var packet;
      try {
        packet = JSON.parse(event.data);
      } catch (error) {
        console.error('Received an invalid chat response:', error);
        return;
      }

      if (packet.event === 'updateUserList') {
        renderUsers(packet.data);
      } else if (packet.event === 'newMessage') {
        renderMessage(packet.data);
      } else if (packet.event === 'newLocationMessage') {
        renderLocationMessage(packet.data);
      } else if (packet.event === 'error') {
        alert(packet.data);
      }
    });

    socket.addEventListener('close', function () {
      if (!stopped) {
        reconnectTimer = window.setTimeout(connect, reconnectDelay);
        reconnectDelay = Math.min(reconnectDelay * 2, 10000);
      }
    });
  }

  function send (event, data) {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      alert('The chat is reconnecting. Please try again.');
      return false;
    }
    socket.send(JSON.stringify({event, data}));
    return true;
  }

  jQuery('#message-form').on('submit', function (event) {
    event.preventDefault();
    var messageTextbox = jQuery('[name=message]');
    if (send('createMessage', {text: messageTextbox.val()})) {
      messageTextbox.val('');
    }
  });

  jQuery('#send-location').on('click', function () {
    var locationButton = jQuery('#send-location');
    if (!navigator.geolocation) {
      alert('Geolocation not supported by your browser.');
      return;
    }

    locationButton.attr('disabled', 'disabled').text('Sending location...');
    navigator.geolocation.getCurrentPosition(function (position) {
      send('createLocationMessage', {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      });
      locationButton.removeAttr('disabled').text('Send location');
    }, function () {
      locationButton.removeAttr('disabled').text('Send location');
      alert('Unable to fetch location.');
    });
  });

  window.addEventListener('pagehide', function () {
    stopped = true;
    window.clearTimeout(reconnectTimer);
    if (socket && socket.readyState < WebSocket.CLOSING) {
      socket.close();
    }
  });

  connect();
}

function initializeSocketChat () {
  var socket = io();

  socket.on('connect', function () {
    socket.emit('join', jQuery.deparam(window.location.search), function (error) {
      if (error) {
        alert(error);
        window.location.href = '/';
      }
    });
  });

  socket.on('disconnect', function () {
    console.log('Disconnected from server');
  });

  socket.on('updateUserList', renderUsers);
  socket.on('newMessage', renderMessage);
  socket.on('newLocationMessage', renderLocationMessage);

  jQuery('#message-form').on('submit', function (event) {
    event.preventDefault();
    var messageTextbox = jQuery('[name=message]');
    socket.emit('createMessage', {text: messageTextbox.val()}, function () {
      messageTextbox.val('');
    });
  });

  jQuery('#send-location').on('click', function () {
    var locationButton = jQuery('#send-location');
    if (!navigator.geolocation) {
      alert('Geolocation not supported by your browser.');
      return;
    }

    locationButton.attr('disabled', 'disabled').text('Sending location...');
    navigator.geolocation.getCurrentPosition(function (position) {
      locationButton.removeAttr('disabled').text('Send location');
      socket.emit('createLocationMessage', {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      });
    }, function () {
      locationButton.removeAttr('disabled').text('Send location');
      alert('Unable to fetch location.');
    });
  });
}

function startLocalSocketChat () {
  var script = document.createElement('script');
  script.src = '/socket.io/socket.io.js';
  script.onload = initializeSocketChat;
  script.onerror = function () {
    alert('The local chat service could not be loaded.');
  };
  document.head.appendChild(script);
}

var params = jQuery.deparam(window.location.search);
fetch('/api/health').then(function (response) {
  if (response.status === 404 &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    startLocalSocketChat();
    return;
  }
  if (!response.ok) {
    throw new Error('Unable to reach the chat service.');
  }
  startCloudflareChat(params);
}).catch(function (error) {
  alert(error.message);
});
