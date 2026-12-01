Feature: Campus Resource Reservation Engine
  Students sign in and reserve study rooms and equipment on CampusHub.
  An open resource can be booked for a future hour, and a second request
  for that same resource and time is rejected.
  The demo accounts come from `npm run seed` and share the DEMO_USER_PASSWORD password.
  Each scenario books on its own open day and cancels its bookings afterwards, so the
  suite can be re-run against the same database.

  Scenario: Student successfully reserves an available study room
    Given student "student-a" is signed in on the CampusHub home page
    When they filter resources by type "ROOM"
    And they select "Study Room 302"
    And they submit a reservation for an open day from "10:00 AM" to "11:00 AM"
    Then they should see a "Reservation confirmed." success message
    And the reservation should appear in their "My Bookings" list for that time window

  Scenario: Student receives conflict alert on double-booking
    Given student "student-a" has reserved "3D Printer A" on an open day from "2:00 PM" to "3:00 PM"
    When "student-a" signs out and student "student-b" signs in
    And "student-b" attempts to reserve "3D Printer A" for that same time
    Then the system should display a conflict alert "This resource is already reserved for the selected time window."
    And the reservation request should not be created
    And no booking for that time window should appear in "student-b"'s "My Bookings" list
