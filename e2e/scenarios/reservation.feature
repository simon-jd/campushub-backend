Feature: Campus Resource Reservation Engine
  Students reserve study rooms and equipment on CampusHub.
  An open resource can be booked for a future hour, and a second request
  for that same resource and time is rejected.

  Scenario: Student successfully reserves an available study room
    Given a student is on the CampusHub home page
    When they filter resources by type "ROOM"
    And they select "Study Room 302"
    And they submit a reservation for an open day from "10:00 AM" to "11:00 AM"
    Then they should see a "Reservation confirmed." success message
    And the reservation should appear in their "My Bookings" list

  Scenario: Student receives conflict alert on double-booking
    Given a resource "3D Printer A" is already reserved on an open day from "2:00 PM" to "3:00 PM"
    When another student attempts to reserve "3D Printer A" for that same time
    Then the system should display a conflict alert "This resource is already reserved for the selected time window."
    And the reservation request should not be created
